/**
 * What if it was Tom? Another truth, or another order of telling, tried
 * beside the filed one. The manuscript is never touched: a what-if is a short
 * list of changes laid over the wall, and the same checks run on both.
 */
import { fallsWith } from "./causes";
import {
  buildStory,
  called,
  labelOf,
  nameOf,
  sayScene,
  toldIn,
  type PlacedTelling,
  type Story,
  type StoryInput,
} from "./model";
import { queriesOf, type StoryQuery } from "./queries";
import { suspicionOf } from "./suspicion";
import { calendarFor, namesItsDay, recount } from "./time";
import {
  storyId,
  type StoryChange,
  type StoryFile,
  type StoryItem,
  type WhatIf,
} from "./types";
import { canBoth, placementsOf } from "./whereabouts";

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

type Changes = Pick<WhatIf, "changes" | "day1">;

/** Whether a change gives something a time that names its day. */
export const isDated = (c: StoryChange): boolean =>
  c.do === "change"
    ? namesItsDay(c.set.when)
    : c.do === "add" && namesItsDay(c.item.when);

/** The filed story with a what-if laid over it. */
export function applyWhatIf(
  file: StoryFile,
  { changes, day1: said }: Changes,
): { file: StoryFile; order?: string[] } {
  // Its calendar comes along with a time that is said in it, and only then.
  const known = new Set([
    ...file.items.map((item) => item.id),
    ...changes.map((c) => (c.do === "add" ? c.item.id : "")),
  ]);
  const dated = changes.some(
    (c) => isDated(c) && (c.do !== "change" || known.has(c.item)),
  );
  const day1 = dated ? calendarFor(file.day1, said) : file.day1;
  // Since it was put by, the wall may have come to count from another day.
  const counted = <T extends Partial<StoryItem>>(set: T): T =>
    set.when && said !== day1 ? { ...set, when: recount(set.when, day1) } : set;
  let next = day1 === file.day1 ? file : { ...file, day1 };
  let order: string[] | undefined;
  for (const change of changes) {
    switch (change.do) {
      case "answer":
        next = {
          ...next,
          questions: next.questions.map((q) => {
            if (q.id !== change.question) return q;
            const next = { ...q, truth: change.answer };
            if (!change.answer) delete next.truth;
            return next;
          }),
        };
        break;
      case "change":
        next = {
          ...next,
          items: next.items.map((item) =>
            item.id === change.item
              ? { ...item, ...counted(change.set) }
              : item,
          ),
        };
        break;
      case "cut":
        next = {
          ...next,
          items: next.items.filter((item) => item.id !== change.item),
        };
        break;
      case "add":
        if (!next.items.some((item) => item.id === change.item.id))
          next = { ...next, items: [...next.items, counted(change.item)] };
        break;
      case "order":
        order = change.scenes;
    }
  }
  return { file: next, order };
}

export const whatIfWas = (answer: string) => `What if it was ${answer}?`;

/** Another person did it: the answer changes, and so does who was there. */
export function whatIfAnswer(
  file: StoryFile,
  question: string,
  answer: string,
): WhatIf | null {
  const q = file.questions.find((x) => x.id === question);
  const next = q?.answers.find((a) => a.id === answer);
  if (!q || !next || q.truth === answer) return null;
  const was = q.answers.find((a) => a.id === q.truth);
  const deed = file.items.find((item) => item.id === q.about);
  const changes: StoryChange[] = [{ do: "answer", question, answer }];
  if (deed && next.who) {
    const others = (deed.who ?? []).filter(
      (id) => id !== was?.who && id !== next.who,
    );
    changes.push({
      do: "change",
      item: deed.id,
      set: {
        who: [next.who, ...others],
        label: was
          ? deed.label.replace(firstName(was.text), firstName(next.text))
          : deed.label,
      },
    });
  }
  return {
    id: storyId(),
    name: whatIfWas(next.text),
    changes,
    createdAt: Date.now(),
  };
}
const firstName = (name: string) =>
  /^(?:mrs?|ms|miss|dr|constable|inspector|captain|sir|lady|lord)\b/i.test(name)
    ? name
    : name.split(" ")[0];

/** Fold one more change into a what-if, replacing what it supersedes. */
export function withChange(whatIf: WhatIf, change: StoryChange): WhatIf {
  let changes = whatIf.changes;
  if (change.do === "change") {
    const known = changes.find(
      (c) => c.do === "change" && c.item === change.item,
    );
    changes = known
      ? changes.map((c) =>
          c === known && c.do === "change"
            ? { ...c, set: { ...c.set, ...change.set } }
            : c,
        )
      : [...changes, change];
  } else if (change.do === "order")
    changes = [...changes.filter((c) => c.do !== "order"), change];
  else if (change.do === "answer")
    changes = [
      ...changes.filter(
        (c) => c.do !== "answer" || c.question !== change.question,
      ),
      change,
    ];
  else if (!changes.some((c) => same(c, change)))
    changes = [...changes, change];
  return { ...whatIf, changes };
}

/** What another answer says of its deed. */
const BY_ANSWER = ["who", "label"];

/**
 * A what-if in the parts that can be put back by themselves. Another answer
 * goes with who did the deed; an hour the deed was given stands on its own.
 */
export function partsOf(
  file: StoryFile,
  changes: StoryChange[],
): StoryChange[][] {
  const answered = new Map<StoryChange, StoryChange>();
  for (const answer of changes) {
    if (answer.do !== "answer") continue;
    const q = file.questions.find((q) => q.id === answer.question);
    const who = q?.answers.find((a) => a.id === answer.answer)?.who;
    const deed = changes.find((c) => c.do === "change" && c.item === q?.about);
    if (who && deed?.do === "change" && deed.set.who?.includes(who))
      answered.set(deed, answer);
  }
  return changes.flatMap((change): StoryChange[][] => {
    if (change.do !== "change") {
      const deed = [...answered.keys()].find((c) => answered.get(c) === change);
      return [deed ? [change, half(deed, true)] : [change]];
    }
    if (!answered.has(change)) return [[change]];
    const rest = half(change, false);
    return rest.do === "change" && Object.keys(rest.set).length ? [[rest]] : [];
  });
}
const half = (change: StoryChange, byAnswer: boolean): StoryChange =>
  change.do === "change"
    ? {
        ...change,
        set: Object.fromEntries(
          Object.entries(change.set).filter(
            ([key]) => BY_ANSWER.includes(key) === byAnswer,
          ),
        ),
      }
    : change;

export interface Break {
  /** What the break is about, in the tried story or the filed one. */
  item?: string;
  say: string;
  passage?: PlacedTelling;
}

export interface Tried {
  story: Story;
  /** Passages that say the filed truth and would have to change. */
  passages: Break[];
  /** Filed things that stop working. */
  things: Break[];
  /** Queries the change raises, and the ones it answers. */
  raised: StoryQuery[];
  settled: StoryQuery[];
}

const sayable = (t: PlacedTelling) =>
  t.telling.how === "shows" ||
  t.telling.how === "pays" ||
  t.telling.how === "hints" ||
  t.telling.how === "says";

/** Lay a what-if over the story and see what breaks. */
export function tryWhatIf(
  input: StoryInput,
  base: Story,
  whatIf: Changes,
): Tried {
  const { file, order } = applyWhatIf(input.file, whatIf);
  const story = buildStory({ ...input, file, order: order ?? input.order });
  const passages: Break[] = [];
  const things: Break[] = [];
  const seen = new Set<string>();
  const tell = (item: StoryItem, say: string) => {
    for (const passage of toldIn(base, item.id).filter(sayable)) {
      if (seen.has(passage.telling.id)) continue;
      seen.add(passage.telling.id);
      passages.push({ item: item.id, say, passage });
    }
  };

  for (const change of whatIf.changes) {
    if (change.do === "change") {
      const was = base.items.get(change.item);
      const now = story.items.get(change.item);
      if (!was || !now) continue;
      const differs: string[] = [];
      if (!same(was.who, now.who))
        differs.push(
          `it says ${
            (was.who ?? [])
              .filter((id) => !now.who?.includes(id))
              .map((id) => nameOf(base, id))
              .join(" and ") || "nobody"
          }`,
        );
      if (!same(was.where, now.where))
        differs.push(`it says ${nameOf(base, was.where)}`);
      if (!same(was.when, now.when))
        differs.push(`it says ${was.when?.text ?? "another time"}`);
      if (was.truth !== now.truth) differs.push("it stands on the old truth");
      if (differs.length) tell(was, `${was.label}: ${differs.join(", ")}`);
    }
    if (change.do === "cut") {
      const was = base.items.get(change.item);
      if (!was) continue;
      tell(was, `${was.label}: it is no longer so`);
      for (const fall of fallsWith(base, was.id)) {
        const item = base.items.get(fall.id)!;
        if (fall.how === "falls") {
          tell(item, `${item.label}: nothing brings it about any more`);
          things.push({
            item: item.id,
            say: `${called(item.label)} falls: it rested on ${called(labelOf(base, fall.through))}`,
          });
        } else
          things.push({
            item: item.id,
            say: `${called(item.label)} stands on less without ${called(labelOf(base, fall.through))}`,
          });
      }
    }
    if (change.do === "answer") {
      const q = base.file.questions.find((x) => x.id === change.question);
      const next = q?.answers.find((a) => a.id === change.answer);
      const was = q?.answers.find((a) => a.id === q.truth);
      if (!q || !next) continue;
      if (q.reveal) {
        const reveal = base.reveals.get(q.id);
        if (reveal && !reveal.lost && !seen.has(reveal.telling.id)) {
          seen.add(reveal.telling.id);
          passages.push({
            say: `The answer comes out here as ${was?.text ?? "somebody else"}`,
            passage: reveal,
          });
        }
      }
      // What pointed at the old answer now misleads, and what ruled out the
      // new one has to be a lie or go.
      const suspicion = suspicionOf(base, q);
      for (const w of suspicion.tracks.flatMap((t) => t.weights)) {
        const item = base.items.get(w.source);
        const lie =
          item?.misleads || (item?.kind === "claim" && item.truth === "false");
        if (w.answer === was?.id && w.way === "for" && item && !lie)
          things.push({
            item: item.id,
            say: `${called(item.label)} points to ${was.text}, and would have to be explained`,
            passage: w.telling,
          });
        if (w.answer !== next.id || w.way !== "against" || lie) continue;
        const claim = item?.kind === "claim";
        things.push({
          ...(item ? { item: item.id } : {}),
          say: claim
            ? `${item!.label}: that would have to be a lie`
            : `${
                item?.label ??
                sayScene(
                  base,
                  base.scenes.findIndex((s) => s.key === w.source),
                )
              }: this shows ${next.text} somewhere else`,
          passage: w.telling,
        });
        if (w.telling && !claim) {
          if (seen.has(w.telling.telling.id)) continue;
          seen.add(w.telling.telling.id);
          passages.push({
            item: w.source,
            say: `${item?.label ?? "This passage"}: it puts ${next.text} somewhere else`,
            passage: w.telling,
          });
        }
      }
    }
  }

  // A moved happening may put somebody in two places the queries group away.
  const moved = new Set(
    whatIf.changes.flatMap((c) => (c.do === "change" ? [c.item] : [])),
  );
  const all = placementsOf(story);
  for (const p of all) {
    if (!moved.has(p.id) || p.source === "claim") continue;
    for (const other of all) {
      if (other.person !== p.person || other.id === p.id) continue;
      if (other.source === "claim" || canBoth(story, p, other).holds !== "no")
        continue;
      const say = `${nameOf(story, p.person)} is already at ${nameOf(story, other.place)}${other.source === "happening" ? `: ${labelOf(story, other.id)}` : ""}`;
      if (!things.some((t) => t.item === other.id || t.say === say))
        things.push({
          item: other.source === "happening" ? other.id : undefined,
          say,
          passage: toldIn(story, other.id)[0],
        });
    }
  }

  const before = queriesOf(base);
  const after = queriesOf(story);
  const key = (q: StoryQuery) => q.id;
  const had = new Set(before.map(key));
  const has = new Set(after.map(key));
  return {
    story,
    passages: passages.sort(
      (a, b) => (a.passage?.at ?? 0) - (b.passage?.at ?? 0),
    ),
    things,
    raised: after.filter((q) => !had.has(key(q))),
    settled: before.filter((q) => !has.has(key(q))),
  };
}

export const OTHER_ORDER = "Another order of telling";

/** What is left of a what-if once its truth is kept: the order it tries. */
export function orderOnly(whatIf: WhatIf): WhatIf | null {
  const changes = whatIf.changes.filter((c) => c.do === "order");
  return changes.length ? { ...whatIf, name: OTHER_ORDER, changes } : null;
}

/**
 * Make a what-if the truth. The text still tells the old story, so the
 * passages that do are marked to be mended.
 */
export function keepWhatIf(
  file: StoryFile,
  whatIf: WhatIf,
  tried: Pick<Tried, "passages">,
): StoryFile {
  const { file: next } = applyWhatIf(file, whatIf);
  const mend = new Map(
    tried.passages.flatMap((b) =>
      b.passage ? [[b.passage.telling.id, b.say]] : [],
    ),
  );
  return {
    ...next,
    items: next.items.map((item) =>
      item.tellings.some((t) => mend.has(t.id))
        ? {
            ...item,
            tellings: item.tellings.map((t) =>
              mend.has(t.id) ? { ...t, mend: `${mend.get(t.id)}.` } : t,
            ),
          }
        : item,
    ),
    // Another order of telling is not a truth to keep: that stays set aside.
    whatIfs: next.whatIfs.flatMap((w) => {
      if (w.id !== whatIf.id) return [w];
      const order = orderOnly(whatIf);
      return order ? [{ ...w, ...order }] : [];
    }),
  };
}
