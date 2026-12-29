/** Where the words themselves put a thing: in the corner, by the door, between the bench and the desk. */
import type { PageLine } from "./page";
import { KINDS } from "./pieces";
import type { TrayItem } from "./tray";

export interface Hint {
  corner?: boolean;
  middle?: boolean;
  /** Keys of other things the page mentions. */
  between?: [string, string];
  by?: string;
  on?: string;
  /** Somebody is behind it, so it stands out from the wall. */
  manned?: boolean;
}

const SURFACES = new Set(["table", "desk", "counter", "chest", "shelf"]);
export const isSurface = (kind: TrayItem["kind"]): boolean =>
  SURFACES.has(kind);

const CORNER = /^[^.;:!?]{0,24}\bin (?:the|a|one|its) (?:\p{Ll}+ )?corner\b/iu;
const MIDDLE = /^[^.;:!?]{0,24}\bin the (?:middle|centre|center)\b/iu;
const NEXT_TO =
  /^(?:\s+\p{Ll}[\p{L}’'-]*){0,3}?\s+(?:just |right |close )?(?:by|beside|near|next to|under|beneath|below|against|opposite|behind|in front of)\s+$/u;
const ON =
  /^(?:\s+\p{Ll}[\p{L}’'-]*){0,3}?\s+(?:on|upon|on top of|across)\s+$/u;

export function hintsOf(
  items: readonly TrayItem[],
  lines: readonly PageLine[],
): Map<string, Hint> {
  const hints = new Map<string, Hint>();
  const add = (key: string, hint: Hint) =>
    hints.set(key, { ...hint, ...hints.get(key) });
  const things = items.filter(
    (item) => item.kind !== "person" && item.kind !== "place",
  );
  const small = (item: TrayItem) =>
    item.kind in KINDS && !!KINDS[item.kind as keyof typeof KINDS].small;

  lines.forEach((line, n) => {
    const text = line.text;
    const here = things
      .flatMap((item) =>
        item.mentions
          .filter((mention) => mention.line === n)
          .map(({ from, to }) => ({ item, from, to })),
      )
      .sort((p, q) => p.from - q.from);
    here.forEach((said, i) => {
      const { item } = said;
      const next = here[i + 1];
      if (
        isSurface(item.kind) &&
        /\bbehind\s+$/iu.test(text.slice(0, said.from))
      )
        add(item.key, { manned: true });
      const after = text.slice(said.to, next?.from ?? text.length);
      if (CORNER.test(after)) add(item.key, { corner: true });
      else if (MIDDLE.test(after)) add(item.key, { middle: true });
      if (!next || next.item === item) return;
      if (
        /\bbetween\s+$/iu.test(text.slice(0, said.from)) &&
        /^\s+and\s+$/u.test(after)
      ) {
        const pair: [string, string] = [item.key, next.item.key];
        const [before, behind] = [here[i - 1], here[i + 2]];
        const it =
          behind && behind.from - next.to < 48
            ? behind
            : before && said.from - before.to < 48
              ? before
              : null;
        if (it && !pair.includes(it.item.key))
          add(it.item.key, { between: pair });
      } else if (NEXT_TO.test(after) && !small(next.item))
        add(item.key, { by: next.item.key });
      else if (ON.test(after) && isSurface(next.item.kind) && small(item))
        add(item.key, { on: next.item.key });
    });
    // "She put her hand on the desk and slid the letter under the ledger": both are on the desk.
    for (const { item, from } of here) {
      if (!small(item)) continue;
      const [table] = here
        .filter((other) => isSurface(other.item.kind))
        .sort((p, q) => Math.abs(p.from - from) - Math.abs(q.from - from));
      if (table) add(item.key, { on: table.item.key });
    }
  });
  return hints;
}
