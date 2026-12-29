/**
 * Pencil: what the wall finds in the text by itself.
 *
 * People, places, times, alibis and likely scene breaks, found by rule on this
 * device. Pencil is only ever an offer. It is drawn faintly, it is never read
 * by a check, and it becomes part of the story when the writer inks it. What
 * they rub out stays rubbed out.
 */
import { makeAnchor } from "./anchors";
import { isTimed, moment, type SceneView, type Story } from "./model";
import { findMentions, type StoryName, type StoryNameKind } from "./names";
import type { ChapterText } from "./text";
import { dayOf, findWhen, readWhenText, type WhenReading } from "./time";
import type { StoryAnchor } from "./types";

export interface PencilName {
  key: string;
  kind: StoryNameKind;
  name: string;
  aliases: string[];
  count: number;
  anchor: StoryAnchor;
}

const TITLE =
  /^(?:mrs?|ms|miss|dr|doctor|sir|lady|lord|captain|colonel|major|sergeant|constable|inspector|detective|superintendent|aunt|uncle|father|mother|brother|sister|madam|madame|monsieur|professor|reverend|king|queen|prince|princess|nurse|judge)\b\.?/i;
const PLACE_NOUN =
  "house|hall|inn|hotel|tavern|pub|bar|café|cafe|church|chapel|abbey|castle|tower|station|harbour|harbor|quay|dock|pier|bridge|causeway|street|road|lane|square|park|garden|gardens|farm|barn|stable|stables|mill|forge|school|college|library|kitchen|parlour|parlor|study|cellar|attic|hallway|corridor|landing|yard|courtyard|orchard|forest|wood|woods|river|lake|island|bay|beach|cove|cave|market|shop|bakery|surgery|hospital|office|bank|court|prison|gaol|jail|palace|temple|theatre|theater|museum|boathouse|lighthouse|greenhouse|cottage|village|town|city|cemetery|graveyard|vestry|crypt|ballroom|bedroom|bathroom|drawing room|dining room|sitting room|nursery|pantry|scullery|camp|fort|gate|well|crossroads|ferry|wharf|warehouse|workshop|studio|deck|cabin|hold";
const PLACE_END = new RegExp(`\\b(?:${PLACE_NOUN})$`, "i");
const PLACE_COMMON = new RegExp(
  `\\b(?:at|in|into|to|from|towards|toward|behind|outside|inside|through|near|by|across|over|beyond|past) (the (?:(?!the |a |an |old |new |same |other |next |last |back |front )[a-z]+ )?(?:${PLACE_NOUN}))\\b`,
  "g",
);
const SPEECH =
  "said|says|asked|answered|replied|told|cried|called|whispered|shouted|muttered|murmured|added|began|agreed|insisted|snapped|laughed|sighed|nodded|smiled|looked|turned|thought|knew|remembered|wanted|sat|stood|walked|came|went|took|felt|heard|saw";

/** Words that stand at the head of a sentence and are nobody's name. */
const PLAIN = new Set(
  "I We He She It They You A An The This That These Those There Here What Which Who Whose Why How Where When While After Before Once Twice But And Or Nor For Yet So If Then Than From To In On At As By With Without Of Off Up Down Out Over Under Into My Our Your His Her Its Their One Two Three Four Five Six Seven Eight Nine Ten Yes No Not Now Never Always Often Only Just Even Still Again Perhaps Maybe Nobody Somebody Everybody Anybody Someone Everyone Nothing Something Everything All Both Each Every Some Many Most Few Such Oh Ah Well Please Good God Let Do Did Does Don't Didn't Is Was Were Are Be Been Has Have Had Can Could Will Would Shall Should May Might Must Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April June July August September October November December Christmas Easter Outside Inside Behind Beside Beyond Between Through Until Since Because Though Although However Therefore Indeed Finally First Second Third Last Next Later Soon Suddenly Chapter Part Section".split(
    " ",
  ),
);
const CAPITALISED =
  /(?<![\p{L}\p{N}’'])\p{Lu}[\p{L}’'-]*\p{L}(?:\.?[ \u00a0]\p{Lu}[\p{L}’'-]*\p{L}){0,3}/gu;
const OPENS = /(?:^|[.!?…:]["”’)]*\s+|\n|["“‘(—–][\s]*)$/;

interface Seen {
  name: string;
  at: number;
  opens: boolean;
}
interface Sighting {
  count: number;
  mid: number;
  person: number;
  place: number;
  the: number;
  anchor: StoryAnchor;
}

const isTitle = (word: string) => TITLE.exec(word)?.[0].length === word.length;
const wordsOf = (name: string) => name.split(/[ \u00a0]/);
const lastOf = (name: string) => wordsOf(name).pop()!;
const speaker = new RegExp(`\\b(?:${SPEECH}) $`);
const speaks = new RegExp(`^,? (?:${SPEECH})\\b`);
const ROLE =
  /["”],? (?:said|asked|replied|answered|cried|called|whispered|shouted|muttered|murmured) (the [a-z]+(?:-[a-z]+)?)(?=[.,;:])/g;

const scans = new WeakMap<ChapterText, Map<string, Sighting>>();

/** Every capitalised name, common place and speaking role of one chapter. */
function scan(chapter: ChapterText): Map<string, Sighting> {
  const known = scans.get(chapter);
  if (known) return known;
  const { text } = chapter;
  const heads = new Set(
    chapter.blocks.filter((b) => b.kind === "heading").map((b) => b.at),
  );
  const seen: Seen[] = [];
  for (const m of text.matchAll(CAPITALISED)) {
    const line = text.lastIndexOf("\n", m.index - 1) + 1;
    if (heads.has(line)) continue;
    let words = wordsOf(m[0]);
    let at = m.index;
    const opens = OPENS.test(text.slice(Math.max(0, at - 6), at) || "\n");
    let moved = false;
    while (words.length && PLAIN.has(words[0].replace(/[’']\w+$/, ""))) {
      at += words[0].length + 1;
      words = words.slice(1);
      moved = true;
    }
    // A name ends where somebody owns something, or where a plain word stands.
    const owns = words.findIndex((w) => /[’']s$/.test(w));
    if (owns >= 0) words = words.slice(0, owns + 1);
    const plain = words.findIndex((w) => PLAIN.has(w));
    if (plain >= 0) words = words.slice(0, plain);
    const name = words
      .join(" ")
      .replace(/[’']s$/, "")
      .replace(/\.$/, "");
    if (name.length < 2 || isTitle(name)) continue;
    seen.push({ name, at, opens: opens && !moved });
  }
  const sure = new Set(seen.filter((s) => !s.opens).map((s) => s.name));
  const first = new Set([...sure].map((name) => wordsOf(name)[0]));
  const out = new Map<string, Sighting>();
  const add = (
    name: string,
    at: number,
    mid: boolean,
    person: number,
    place: number,
  ) => {
    const the = /\bthe $/i.test(text.slice(Math.max(0, at - 4), at)) ? 1 : 0;
    const old = out.get(name);
    if (old) {
      old.count++;
      old.mid += mid ? 1 : 0;
      old.person += person;
      old.place += place;
      old.the += the;
    } else
      out.set(name, {
        count: 1,
        mid: mid ? 1 : 0,
        person,
        place,
        the,
        anchor: makeAnchor(chapter.folio, text, at, at + name.length),
      });
  };
  for (const { name: raw, at: from, opens } of seen) {
    let name = raw;
    let at = from;
    const words = wordsOf(name);
    // "Poor Ruth said": the first word is only the start of a sentence.
    if (
      opens &&
      words.length > 1 &&
      !isTitle(words[0]) &&
      !first.has(words[0]) &&
      sure.has(words.slice(1).join(" "))
    ) {
      at += words[0].length + 1;
      name = words.slice(1).join(" ");
    }
    const before = text.slice(Math.max(0, at - 24), at);
    const after = text.slice(at + name.length, at + name.length + 24);
    add(
      name,
      at,
      !opens || name.includes(" "),
      (TITLE.test(name) ? 3 : 0) +
        (speaker.test(before) ? 2 : 0) +
        (speaks.test(after) ? 2 : 0) +
        (/^[’']s (?:eyes|hands?|face|voice|hair|mother|father|wife|husband)/.test(
          after,
        )
          ? 2
          : 0),
      (PLACE_END.test(name) ? 4 : 0) +
        (/\b(?:at|in|into|to|from|near|towards|outside)(?: the)? $/.test(before)
          ? 2
          : 0) +
        (/\bthe $/i.test(before) ? 1 : 0),
    );
  }
  for (const m of text.matchAll(PLACE_COMMON))
    add(m[1].slice(4), m.index + m[0].length - m[1].length + 4, true, 0, 3);
  for (const m of text.matchAll(ROLE))
    add(m[1].slice(4), m.index + m[0].length - m[1].length + 4, true, 3, 0);
  scans.set(chapter, out);
  return out;
}

/** Names and common places that come back, and are not on the list yet. */
export function pencilNames(
  chapters: readonly ChapterText[],
  names: readonly StoryName[],
  rubbed: readonly string[] = [],
): PencilName[] {
  const all = new Map<string, Sighting>();
  for (const chapter of chapters)
    for (const [name, s] of scan(chapter)) {
      const old = all.get(name);
      if (!old) all.set(name, { ...s });
      else {
        old.count += s.count;
        old.mid += s.mid;
        old.person += s.person;
        old.place += s.place;
        old.the += s.the;
      }
    }
  for (const [name, s] of all) if (!s.mid) all.delete(name);

  const isPlace = (s: Sighting) => s.place > s.person;
  const people = [...all].filter(([, s]) => !isPlace(s));
  const titled = people.filter(([name]) => TITLE.test(name)).map(([n]) => n);
  const full = people
    .map(([n]) => n)
    .filter((n) => n.includes(" ") && !TITLE.test(n));
  const only = (list: string[]) => (list.length === 1 ? list[0] : undefined);
  /** The name this one is short for, when there is just one it can be. */
  const longer = (name: string): string | undefined => {
    const s = all.get(name)!;
    if (isPlace(s) || full.includes(name)) return undefined;
    const last = lastOf(name);
    if (titled.includes(name)) {
      const whole = only(full.filter((n) => lastOf(n) === last));
      if (whole) return whole;
      // "Mr Julian", once, is Julian; "Mrs Pell", always, is Mrs Pell.
      const bare = all.get(last);
      return bare && s.count < 2 && bare.count > s.count ? last : undefined;
    }
    const whole = full.filter((n) => wordsOf(n).includes(name));
    if (whole.length) return only(whole);
    return only(
      titled.filter((n) => lastOf(n) === name && all.get(n)!.count > 1),
    );
  };

  const taken = new Set(
    names.flatMap((n) => [n.name, ...n.aliases].map((x) => x.toLowerCase())),
  );
  const takenWords = new Set(
    [...taken].flatMap((x) => wordsOf(x)).filter((w) => w !== "the"),
  );
  const isTaken = (name: string) =>
    taken.has(name.toLowerCase()) ||
    taken.has(`the ${name.toLowerCase()}`) ||
    // The bare surname, or "Mr Thorne", of somebody already on the list.
    ((!name.includes(" ") || TITLE.test(name)) &&
      takenWords.has(lastOf(name).toLowerCase()));

  const short = new Map<string, string[]>();
  for (const [name] of people) {
    const whole = longer(name);
    if (whole) short.set(whole, [...(short.get(whole) ?? []), name]);
  }
  const out: PencilName[] = [];
  for (const [name, s] of all) {
    if (isTaken(name) || longer(name)) continue;
    const aliases = (short.get(name) ?? []).flatMap((n) => [
      n,
      ...(short.get(n) ?? []),
    ]);
    const count =
      s.count + aliases.reduce((n, a) => n + (all.get(a)?.count ?? 0), 0);
    if (count < 2) continue;
    const shown = s.the * 2 > s.count ? `the ${name}` : name;
    const key = `name:${shown}`;
    if (rubbed.includes(key)) continue;
    out.push({
      key,
      kind: isPlace(s) ? "place" : "person",
      name: shown,
      aliases,
      count,
      anchor: s.anchor,
    });
  }
  return out.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/* ── A scene's when, where and who ─────────────────────────────────────── */

export interface PencilScene {
  when?: WhenReading;
  where?: string;
  present: string[];
}

/** What a scene's own words suggest for whatever has not been said of it. */
export function pencilScene(story: Story, index: number): PencilScene {
  const scene = story.scenes[index];
  if (!scene) return { present: [] };
  const chapter = story.chapters[scene.chapter];
  const text = chapter.text.slice(scene.from, scene.to);
  const names = [...story.names.values()];
  const mentions = findMentions(text, names);
  const out: PencilScene = { present: [] };

  if (!scene.note?.when) {
    const [phrase] = findWhen(text.slice(0, 420));
    if (phrase) {
      // The scene before it says what day "that evening" belongs to.
      const before = story.scenes
        .slice(0, index)
        .reverse()
        .find((s) => Number.isFinite(s.time.lo));
      const reading = readWhenText(phrase.text, {
        day1: story.file.day1,
        ...(before
          ? { day: dayOf(before.time.lo - 300), near: before.time.lo }
          : {}),
      });
      if (reading.from !== undefined || reading.to !== undefined)
        out.when = reading;
    }
  }
  if (!scene.place) {
    const places = new Map<string, number>();
    for (const m of mentions)
      if (story.names.get(m.id)?.kind === "place")
        places.set(m.id, (places.get(m.id) ?? 0) + (m.from < 500 ? 2 : 1));
    out.where = [...places].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  const seen = new Map<string, number>();
  for (const m of mentions) {
    if (story.names.get(m.id)?.kind !== "person") continue;
    const after = text.slice(m.to, m.to + 20);
    const before = text.slice(Math.max(0, m.from - 14), m.from);
    const acts =
      new RegExp(`^,? (?:${SPEECH})\\b`).test(after) ||
      new RegExp(`\\b(?:${SPEECH}) $`).test(before);
    // Only talked about is not the same as being there.
    const quoted = inSpeech(text, m.from);
    seen.set(
      m.id,
      (seen.get(m.id) ?? 0) + (acts && !quoted ? 2 : quoted ? 0 : 1),
    );
  }
  out.present = [...seen]
    .filter(([id, weight]) => weight > 1 && !scene.present.includes(id))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
  return out;
}

/** Whether an offset sits inside quotation marks, within its paragraph. */
export function inSpeech(text: string, at: number): boolean {
  const start = text.lastIndexOf("\n", at - 1) + 1;
  const line = text.slice(start, at);
  const curly =
    (line.match(/“/g)?.length ?? 0) - (line.match(/”/g)?.length ?? 0);
  if (curly !== 0) return curly > 0;
  return ((line.match(/"/g)?.length ?? 0) & 1) === 1;
}

/** Who a line of speech belongs to, from the words around it. */
export function speakerAt(
  text: string,
  at: number,
  names: readonly StoryName[],
): string | undefined {
  const start = text.lastIndexOf("\n", at - 1) + 1;
  const end = text.indexOf("\n", at);
  const line = text.slice(start, end < 0 ? undefined : end);
  const people = names.filter((n) => n.kind === "person");
  const outside = findMentions(line, people).filter(
    (m) => !inSpeech(line, m.from),
  );
  const tagged = outside.find(
    (m) =>
      new RegExp(`\\b(?:${SPEECH}) $`).test(line.slice(0, m.from)) ||
      new RegExp(`^,? (?:${SPEECH})\\b`).test(line.slice(m.to)),
  );
  return (tagged ?? outside[0])?.id;
}

/* ── Alibis and breaks ─────────────────────────────────────────────────── */

/**
 * A time found in a scene, read from where the scene stands. Somebody's word
 * is of the past, and in a story with a question to answer, of that night.
 */
export function readInScene(
  story: Story,
  scene: SceneView | undefined,
  text: string,
  word = false,
): WhenReading {
  const near =
    scene && Number.isFinite(scene.time.lo) ? scene.time.lo : undefined;
  const deed = story.file.questions
    .map(({ about }) => (about ? story.times.get(about) : undefined))
    .find((time) => time && isTimed(time));
  return readWhenText(text, {
    day1: story.file.day1,
    ...(near === undefined ? {} : { near, day: dayOf(near - 300) }),
    ...(word ? { past: true, ...(deed && { deed: moment(deed)! }) } : {}),
  });
}

export interface PencilClaim {
  key: string;
  speaker?: string;
  where?: string;
  when?: WhenReading;
  words: string;
  anchor: StoryAnchor;
  scene: number;
}

const ALIBI =
  /\b(?:I|we|I[’']d|we[’']d) (?:was|were|been|stayed|never left|didn[’']t leave|sat|slept|went (?:straight )?to|walked to)\b[^.!?”"]*/gi;

/** Speech in which somebody says where they were. */
export function pencilClaims(
  story: Story,
  rubbed: readonly string[] = [],
): PencilClaim[] {
  const names = [...story.names.values()];
  const places = names.filter((n) => n.kind === "place");
  const out: PencilClaim[] = [];
  for (const scene of story.scenes) {
    const chapter = story.chapters[scene.chapter];
    const text = chapter.text.slice(scene.from, scene.to);
    for (const m of text.matchAll(ALIBI)) {
      if (!inSpeech(text, m.index)) continue;
      const words = m[0].trim().replace(/[,\s]+$/, "");
      const at = findMentions(words, places)[0]?.id;
      const [time] = findWhen(words);
      if (!at && !time) continue;
      const key = `claim:${words.slice(0, 60)}`;
      if (rubbed.includes(key)) continue;
      const from = scene.from + m.index;
      const filed = [...story.tellings.values()]
        .flat()
        .some(
          (t) =>
            !t.lost &&
            t.scene === scene.index &&
            t.from < from + words.length &&
            t.to > from,
        );
      if (filed) continue;
      out.push({
        key,
        speaker: speakerAt(text, m.index, names),
        where: at,
        ...(time ? { when: readInScene(story, scene, time.text, true) } : {}),
        words,
        anchor: makeAnchor(
          chapter.folio,
          chapter.text,
          from,
          from + words.length,
        ),
        scene: scene.index,
      });
    }
  }
  return out;
}

export interface PencilBreak {
  key: string;
  opening: string;
  anchor: StoryAnchor;
  /** Index of the scene it would cut. */
  scene: number;
}

const JUMP =
  /^(?:The (?:next|following) (?:day|morning|afternoon|evening|night|week)|Next (?:day|morning|evening)|(?:\w+ )?(?:days?|weeks?|months?|years?|hours?) (?:later|passed|went by)|(?:On )?(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day (?:morning|afternoon|evening|night)?|The (?:day|morning|night) after|By (?:morning|noon|evening|nightfall|dawn)|In the morning)\b/;

/** Paragraphs that read like a new scene although nothing marks one. */
export function pencilBreaks(
  story: Story,
  rubbed: readonly string[] = [],
): PencilBreak[] {
  const out: PencilBreak[] = [];
  for (const scene of story.scenes) {
    const chapter = story.chapters[scene.chapter];
    for (const block of chapter.blocks) {
      if (block.at <= scene.from || block.at >= scene.to) continue;
      if (block.kind !== "paragraph") continue;
      if (!block.gap && !JUMP.test(block.text)) continue;
      const opening = block.text.slice(0, 48);
      const key = `break:${opening}`;
      if (rubbed.includes(key)) continue;
      const end = Math.min(block.text.length, 60);
      out.push({
        key,
        opening,
        anchor: makeAnchor(
          chapter.folio,
          chapter.text,
          block.at,
          block.at + end,
        ),
        scene: scene.index,
      });
    }
  }
  return out;
}
