/**
 * What a lens cannot say, because it has not been filed. A gap is never held
 * against the story; the wall only owns up to it.
 */
import { isTimed, sayList, toldIn, type Story } from "./model";
import type { StoryLens } from "./queries";
import { placementsOf, travelBetween } from "./whereabouts";

const count = (n: number, one: string, many: string) =>
  n === 1 ? `One ${one}` : `${n} ${many}`;

export function gapsOf(story: Story, lens: StoryLens): string[] {
  const out: string[] = [];
  const items = [...story.items.values()];
  const say = (n: number, one: string, many: string) => {
    if (n) out.push(count(n, one, many));
  };
  const happenings = items.filter((i) => i.kind === "happening");
  const untimed = (list: typeof items) =>
    list.filter((i) => !isTimed(story.times.get(i.id)!)).length;

  switch (lens) {
    case "threads": {
      const loose = items.filter(
        (i) =>
          i.kind !== "law" && i.kind !== "fact" && !toldIn(story, i.id).length,
      ).length;
      say(
        loose,
        "thing is not tied to any words, so the reader is not counted as having it.",
        "things are not tied to any words, so the reader is not counted as having them.",
      );
      break;
    }
    case "whereabouts": {
      const placeless = happenings.filter(
        (i) => i.who?.length && !i.where,
      ).length;
      say(
        placeless,
        "happening says who but not where.",
        "happenings say who but not where.",
      );
      say(
        untimed(happenings),
        "happening has no time.",
        "happenings have no time.",
      );
      say(
        untimed(items.filter((i) => i.kind === "claim" && !!i.where)),
        "claim says where but not when.",
        "claims say where but not when.",
      );
      // Roads somebody has to have taken, and nobody has measured.
      const roads = new Set<string>();
      const last = new Map<string, string>();
      for (const p of placementsOf(story)
        .filter((x) => x.source !== "claim")
        .sort((a, b) => a.lo + a.hi - b.lo - b.hi)) {
        const from = last.get(p.person);
        last.set(p.person, p.place);
        if (!from || from === p.place) continue;
        if (travelBetween(story, from, p.place) === undefined)
          roads.add([from, p.place].sort().join("\n"));
      }
      if (roads.size) {
        const [first] = roads;
        const [a, b] = first
          .split("\n")
          .map((id) => story.names.get(id)?.name ?? "?");
        out.push(
          roads.size === 1
            ? `Nobody has said how long it takes from ${a} to ${b}.`
            : `Nobody has said how long ${roads.size} roads take, ${a} to ${b} among them.`,
        );
      }
      break;
    }
    case "knows": {
      const scenes = story.scenes.filter((s) => !s.present.length).length;
      say(
        scenes,
        "scene does not say who is in it.",
        "scenes do not say who is in them.",
      );
      const mute = items.reduce(
        (n, i) =>
          n +
          (i.kind === "law" || i.kind === "fact"
            ? 0
            : toldIn(story, i.id).filter(
                (t) =>
                  (t.telling.how === "says" || t.telling.how === "uses") &&
                  !t.telling.who?.length,
              ).length),
        0,
      );
      say(
        mute,
        "passage does not say who hears it, or who acts on it.",
        "passages do not say who hears them, or who acts on them.",
      );
      break;
    }
    case "suspicion": {
      const open = story.file.questions.filter((q) => !q.truth).length;
      say(
        open,
        "question has no true answer yet.",
        "questions have no true answer yet.",
      );
      const silent = items.filter(
        (i) =>
          i.kind === "clue" && !i.bears?.length && toldIn(story, i.id).length,
      );
      if (story.file.questions.length && silent.length)
        out.push(
          silent.length <= 3
            ? `Nobody has said whom this points to: ${sayList(silent.map((i) => i.label))}.`
            : `${silent.length} clues do not say whom they point to.`,
        );
      break;
    }
    case "causes":
      say(
        untimed(happenings),
        "happening has no time, and stands last.",
        "happenings have no time, and stand last.",
      );
      break;
    case "laws": {
      const bare = items.filter((i) => i.kind === "law" && !i.only).length;
      say(
        bare,
        "law is in words only, so nothing is checked against it.",
        "laws are in words only, so nothing is checked against them.",
      );
      break;
    }
    case "people":
      break;
  }
  return out;
}
