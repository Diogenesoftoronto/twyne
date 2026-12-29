/**
 * What a correction does to the words: the marks a copy editor would make on
 * them, and the smallest edit that carries it out.
 */

export type Stroke =
  | { mark: "kept"; text: string }
  /** Struck through. */
  | { mark: "out"; text: string }
  /** Written in above a caret. */
  | { mark: "in"; text: string }
  /** Struck through, with the right words above. */
  | { mark: "for"; text: string; put: string }
  /** Three lines under it: a capital. */
  | { mark: "capital"; text: string; put: string }
  /** A stroke through the letter: a small one. */
  | { mark: "small"; text: string; put: string }
  /** An upright between two words that ran together. */
  | { mark: "part" }
  /** Close the gap up. */
  | { mark: "close"; text: string };

const WORDS = /[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}]+)*|\s+|[^\p{L}\p{N}\s]/gu;
const split = (text: string): string[] => text.match(WORDS) ?? [];
const isWord = (text: string) => /[\p{L}\p{N}]/u.test(text);

/** Whether two words differ in nothing but the case of the first letter. */
const sameButCase = (a: string, b: string) =>
  a !== b && a.slice(1) === b.slice(1) && a.toLowerCase() === b.toLowerCase();

/** The longest run of words two texts share, as pairs of places. */
function shared(a: string[], b: string[]): [number, number][] {
  const same = (x: string, y: string) => x === y || sameButCase(x, y);
  const best = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      best[i][j] = same(a[i], b[j])
        ? best[i + 1][j + 1] + (isWord(a[i]) ? 3 : 1)
        : Math.max(best[i + 1][j], best[i][j + 1]);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; )
    if (
      same(a[i], b[j]) &&
      best[i][j] === best[i + 1][j + 1] + (isWord(a[i]) ? 3 : 1)
    )
      pairs.push([i++, j++]);
    else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  return pairs;
}

/** Marks that turn `text` into `fix`. */
export function strokesFor(text: string, fix: string): Stroke[] {
  if (!fix) return [{ mark: "out", text }];
  const strokes: Stroke[] = [];
  const add = (out: string, put: string) => {
    if (!out && !put) return;
    if (!put) strokes.push({ mark: "out", text: out });
    else if (!out) strokes.push({ mark: "in", text: put });
    else if (/^\s+$/.test(out) && !/\s/.test(put))
      strokes.push({ mark: "close", text: out }, { mark: "in", text: put });
    else strokes.push({ mark: "for", text: out, put });
  };
  const [a, b] = [split(text), split(fix)];
  // Words that ran together, or fell apart, show best as such.
  const bare = (s: string) => s.replace(/\s+/g, "");
  if (text !== fix && bare(text) === bare(fix)) {
    let [i, j] = [0, 0];
    let kept = "";
    const keep = () => {
      if (kept) strokes.push({ mark: "kept", text: kept });
      kept = "";
    };
    while (i < text.length || j < fix.length) {
      if (text[i] === fix[j]) {
        kept += text[i++];
        j++;
      } else if (/\s/.test(fix[j] ?? "")) {
        keep();
        strokes.push({ mark: "part" });
        j++;
      } else {
        keep();
        const gap = /^\s+/.exec(text.slice(i))![0];
        strokes.push({ mark: "close", text: gap });
        i += gap.length;
      }
    }
    keep();
    return strokes;
  }
  let [i, j] = [0, 0];
  for (const [x, y] of [...shared(a, b), [a.length, b.length]]) {
    add(a.slice(i, x).join(""), b.slice(j, y).join(""));
    if (x < a.length) {
      const [was, now] = [a[x], b[y]];
      if (was === now) strokes.push({ mark: "kept", text: was });
      else
        strokes.push({
          mark: now[0] === now[0].toUpperCase() ? "capital" : "small",
          text: was,
          put: now,
        });
    }
    [i, j] = [x + 1, y + 1];
  }
  // Neighbours that say the same are one stroke.
  return strokes.reduce<Stroke[]>((all, stroke) => {
    const last = all[all.length - 1];
    if (last?.mark === "kept" && stroke.mark === "kept")
      last.text += stroke.text;
    else all.push({ ...stroke });
    return all;
  }, []);
}

export interface Edit {
  from: number;
  to: number;
  put: string;
}

const SPACE = /\s/;
const OPENS = /[“‘"'([]/;

/**
 * The smallest edit of `text` that puts `fix` where `from`–`to` stands. Words
 * that are only taken out take one space with them.
 */
export function editFor(
  text: string,
  from: number,
  to: number,
  fix: string,
): Edit {
  if (!fix) {
    const [before, after] = [text[from - 1], text[to]];
    if (
      after !== undefined &&
      SPACE.test(after) &&
      (before === undefined || SPACE.test(before) || OPENS.test(before))
    )
      to++;
    else if (before !== undefined && SPACE.test(before)) from--;
    return { from, to, put: "" };
  }
  const old = text.slice(from, to);
  let head = 0;
  while (head < old.length && head < fix.length && old[head] === fix[head])
    head++;
  let tail = 0;
  while (
    tail < old.length - head &&
    tail < fix.length - head &&
    old[old.length - 1 - tail] === fix[fix.length - 1 - tail]
  )
    tail++;
  // Never cut a letter that takes two units in half.
  if (/[\uD800-\uDBFF]/.test(old[head - 1] ?? "")) head--;
  if (tail && /[\uDC00-\uDFFF]/.test(old[old.length - tail] ?? "")) tail--;
  return {
    from: from + head,
    to: to - tail,
    put: fix.slice(head, fix.length - tail),
  };
}

/** Words round a passage, cut where words end. */
export function around(
  text: string,
  from: number,
  to: number,
  room = 46,
  roomAfter = room,
): { before: string; after: string } {
  // Nothing is gained by looking past the line or the sentence.
  let start = Math.max(0, from - room);
  let end = Math.min(text.length, to + roomAfter);
  const head = text.slice(start, from);
  const line = Math.max(
    head.lastIndexOf("\n"),
    ...[...head.matchAll(/[.!?…]["”’)]*\s+(?=\S)/g)].map(
      (m) => m.index + m[0].length - 1,
    ),
  );
  if (line >= 0) start += line + 1;
  else if (start > 0) {
    const cut = head.search(/\s/);
    if (cut >= 0) start += cut + 1;
  }
  const rest = text.slice(to, end);
  const stop = /\n|[.!?…]["”’)]*(?=\s|$)/.exec(rest);
  if (stop) end = to + stop.index + (stop[0] === "\n" ? 0 : stop[0].length);
  else if (end < text.length) {
    const cut = rest.search(/\s\S*$/);
    if (cut >= 0) end = to + cut;
  }
  return {
    before:
      (start > 0 && !/[.!?…\n]["”’)]*\s*$/.test(text.slice(0, start))
        ? "… "
        : "") + text.slice(start, from),
    after:
      text.slice(to, end) +
      (end < text.length && !/[.!?…]["”’)]*$/.test(text.slice(to, end))
        ? " …"
        : ""),
  };
}
