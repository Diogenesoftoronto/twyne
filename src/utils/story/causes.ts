/** Because, therefore: what rests on what, and what falls with it. */
import type { Story } from "./model";

/** What an item directly rests on. */
export function restsOn(story: Story, id: string): string[] {
  const item = story.items.get(id);
  if (!item) return [];
  const ids =
    item.kind === "happening"
      ? (item.causes ?? [])
      : item.kind === "clue" && item.from
        ? [item.from]
        : item.kind === "claim" && item.against
          ? [item.against]
          : [];
  return ids.filter((x) => story.items.has(x));
}

/** What directly rests on an item. */
export const restingOn = (story: Story, id: string): string[] =>
  [...story.items.keys()].filter((x) => restsOn(story, x).includes(id));

export interface Fall {
  id: string;
  /** Nothing else holds it up, or something else still does. */
  how: "falls" | "weakens";
  /** What let it go. */
  through: string;
}

/** Everything that goes, or is left standing on less, if this one is cut. */
export function fallsWith(story: Story, id: string): Fall[] {
  const gone = new Set([id]);
  const out = new Map<string, Fall>();
  const queue = [id];
  while (queue.length) {
    const cut = queue.shift()!;
    for (const next of restingOn(story, cut)) {
      if (gone.has(next)) continue;
      const left = restsOn(story, next).filter((x) => !gone.has(x));
      if (left.length)
        out.set(next, { id: next, how: "weakens", through: cut });
      else {
        gone.add(next);
        out.set(next, { id: next, how: "falls", through: cut });
        queue.push(next);
      }
    }
  }
  return [...out.values()];
}

/** Happenings that simply occur. The first of all needs no reason. */
export function withoutCause(story: Story): string[] {
  const first = story.order[0];
  return [...story.order, ...story.undated].filter((id) => {
    const item = story.items.get(id)!;
    return id !== first && !item.chance && !restsOn(story, id).length;
  });
}

/** A happening that, followed back, is its own reason. */
export function circles(story: Story): string[][] {
  const out: string[][] = [];
  const done = new Set<string>();
  const walk = (id: string, path: string[]) => {
    const at = path.indexOf(id);
    if (at >= 0) {
      const ring = path.slice(at);
      if (
        !out.some(
          (r) => r.length === ring.length && r.every((x) => ring.includes(x)),
        )
      )
        out.push(ring);
      return;
    }
    if (done.has(id)) return;
    for (const cause of restsOn(story, id)) walk(cause, [...path, id]);
    done.add(id);
  };
  for (const id of story.items.keys()) walk(id, []);
  return out;
}
