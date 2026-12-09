/**
 * Word-level manuscript diff.
 *
 * Two passes keep book-length text fast: paragraphs are aligned first (cheap,
 * by exact match), then only the paragraphs that differ are diffed word by
 * word. Every step has a cost cap; past it, the region is reported as one
 * replacement rather than freezing the page to find a perfect alignment.
 *
 * The result is a flat list of operations over the joined text, with "\n"
 * between paragraphs, so it can be mapped onto editor positions or rendered.
 */

export type DiffOp = "equal" | "insert" | "delete";
export interface DiffPart {
  op: DiffOp;
  text: string;
}

/** Max edit distance Myers explores before giving up on a region. */
export const MAX_EDIT_DISTANCE = 1500;

/** Words, runs of whitespace, and single punctuation marks. */
export function tokenize(text: string): string[] {
  return text.match(/[\p{L}\p{N}\p{M}'’_-]+|\s+|[^\s\p{L}\p{N}]/gu) ?? [];
}

/**
 * Myers' O((N+M)·D) shortest edit script over token arrays. Returns null when
 * the edit distance exceeds `maxD`.
 */
export function myers<T>(a: readonly T[], b: readonly T[], maxD: number): DiffPart[] | null {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, maxD);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = false;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
          ? v[offset + k + 1]
          : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
  }
  if (!found) return null;
  // Walk the trace backwards into a script of single-token steps.
  const steps: Array<{ op: DiffOp; token: T }> = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const vd = trace[d];
    const k = x - y;
    const prevK =
      k === -d || (k !== d && vd[offset + k - 1] < vd[offset + k + 1])
        ? k + 1
        : k - 1;
    const prevX = vd[offset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      steps.push({ op: "equal", token: a[x - 1] });
      x--;
      y--;
    }
    if (d > 0) {
      if (x === prevX) steps.push({ op: "insert", token: b[y - 1] });
      else steps.push({ op: "delete", token: a[x - 1] });
    }
    x = prevX;
    y = prevY;
  }
  steps.reverse();
  return steps.map((step) => ({ op: step.op, text: String(step.token) }));
}

/** Merge adjacent parts with the same op; drop empty ones. */
function coalesce(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  for (const part of parts) {
    if (!part.text) continue;
    const last = out[out.length - 1];
    if (last && last.op === part.op) last.text += part.text;
    else out.push({ ...part });
  }
  return out;
}

/**
 * Make a word diff readable: a lone space or punctuation mark that happens to
 * match inside a rewritten phrase is folded into the change around it.
 */
function tidy(parts: DiffPart[]): DiffPart[] {
  const merged = coalesce(parts);
  const out: DiffPart[] = [];
  for (let i = 0; i < merged.length; i++) {
    const part = merged[i];
    const prev = out[out.length - 1];
    const next = merged[i + 1];
    if (
      part.op === "equal" &&
      prev &&
      prev.op !== "equal" &&
      next &&
      next.op !== "equal" &&
      /^[\s\p{P}]{1,2}$/u.test(part.text)
    ) {
      out.push({ op: "delete", text: part.text }, { op: "insert", text: part.text });
      continue;
    }
    out.push(part);
  }
  // Group: within a run of changes, all deletions first, then insertions.
  const grouped: DiffPart[] = [];
  let run: DiffPart[] = [];
  const flush = () => {
    grouped.push(
      ...coalesce(run.filter((p) => p.op === "delete")),
      ...coalesce(run.filter((p) => p.op === "insert")),
    );
    run = [];
  };
  for (const part of out) {
    if (part.op === "equal") {
      flush();
      grouped.push(part);
    } else run.push(part);
  }
  flush();
  return coalesce(grouped);
}

/** Word diff of two strings. */
export function diffWords(before: string, after: string): DiffPart[] {
  if (before === after) return before ? [{ op: "equal", text: before }] : [];
  const a = tokenize(before);
  const b = tokenize(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const middle =
    myers(a.slice(start, endA), b.slice(start, endB), MAX_EDIT_DISTANCE) ?? [
      { op: "delete" as const, text: a.slice(start, endA).join("") },
      { op: "insert" as const, text: b.slice(start, endB).join("") },
    ];
  return tidy([
    { op: "equal", text: a.slice(0, start).join("") },
    ...middle,
    { op: "equal", text: a.slice(endA).join("") },
  ]);
}

/**
 * Diff two manuscripts given as paragraphs. Returns flat parts over the
 * paragraphs joined with "\n".
 */
export function diffParagraphs(before: string[], after: string[]): DiffPart[] {
  const aligned =
    myers(before, after, MAX_EDIT_DISTANCE) ?? [
      ...before.map((text) => ({ op: "delete" as const, text })),
      ...after.map((text) => ({ op: "insert" as const, text })),
    ];
  // Each step is one whole paragraph. Pair a run of deletions with the run of
  // insertions after it, so an edited paragraph diffs word by word instead of
  // showing as removed-then-added.
  type Unit = { whole?: "delete" | "insert"; parts: DiffPart[] };
  const units: Unit[] = [];
  for (let i = 0; i < aligned.length; ) {
    if (aligned[i].op === "equal") {
      units.push({ parts: [{ op: "equal", text: aligned[i].text }] });
      i++;
      continue;
    }
    const removed: string[] = [];
    const added: string[] = [];
    while (i < aligned.length && aligned[i].op !== "equal") {
      if (aligned[i].op === "delete") removed.push(aligned[i].text);
      else added.push(aligned[i].text);
      i++;
    }
    const pairs = Math.min(removed.length, added.length);
    for (let p = 0; p < pairs; p++)
      units.push({ parts: diffWords(removed[p], added[p]) });
    for (const text of removed.slice(pairs))
      units.push({ whole: "delete", parts: [{ op: "delete", text }] });
    for (const text of added.slice(pairs))
      units.push({ whole: "insert", parts: [{ op: "insert", text }] });
  }
  // Join units with "\n". A break exists in the old text between two units
  // that both have old text, and in the new text between two that both have
  // new text. Each side's break goes in only once, after the previous unit on
  // that side, so equal text joins back into exactly each manuscript.
  const parts: DiffPart[] = [];
  let hasOld = false;
  let hasNew = false;
  for (const unit of units) {
    const old = unit.whole !== "insert";
    const neu = unit.whole !== "delete";
    const oldBreak = old && hasOld;
    const newBreak = neu && hasNew;
    if (oldBreak && newBreak) parts.push({ op: "equal", text: "\n" });
    else if (oldBreak) parts.push({ op: "delete", text: "\n" });
    else if (newBreak) parts.push({ op: "insert", text: "\n" });
    parts.push(...unit.parts);
    hasOld ||= old;
    hasNew ||= neu;
  }
  return coalesce(parts);
}

export interface DiffSummary {
  /** Number of separate changed places. */
  changes: number;
  wordsAdded: number;
  wordsRemoved: number;
}

export function summarizeDiff(parts: DiffPart[]): DiffSummary {
  let changes = 0;
  let wordsAdded = 0;
  let wordsRemoved = 0;
  let inChange = false;
  const count = (text: string) =>
    (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;
  for (const part of parts) {
    if (part.op === "equal") {
      inChange = false;
      continue;
    }
    if (!inChange) changes++;
    inChange = true;
    if (part.op === "insert") wordsAdded += count(part.text);
    else wordsRemoved += count(part.text);
  }
  return { changes, wordsAdded, wordsRemoved };
}

/** Paragraph texts of an HTML manuscript, without needing a DOM. */
export function htmlParagraphs(html: string): string[] {
  const named: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: "\u00a0",
  };
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|h[1-6]|li|blockquote|pre|div|tr)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
      if (code[0] !== "#") return named[code.toLowerCase()] ?? entity;
      const value =
        code[1]?.toLowerCase() === "x"
          ? Number.parseInt(code.slice(2), 16)
          : Number.parseInt(code.slice(1), 10);
      return Number.isInteger(value) && value >= 0 && value <= 0x10ffff
        ? String.fromCodePoint(value)
        : entity;
    })
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter(Boolean);
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};
const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ESCAPES[c]);

/**
 * Render parts as paragraphs of HTML with <ins>/<del>. Text is escaped, so the
 * output is safe to place in the page. `data-change` numbers each changed
 * place in reading order, for staged animation.
 */
export function diffToHtml(parts: DiffPart[]): string {
  const paragraphs: string[] = [];
  let current = "";
  let change = -1;
  let inChange = false;
  const push = (op: DiffOp, text: string) => {
    if (!text) return;
    const safe = escapeHtml(text);
    if (op === "equal") current += safe;
    else {
      // Keep edge spaces outside the mark, so it hugs the words.
      const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(safe)!;
      const tag = op === "insert" ? "ins" : "del";
      current += core
        ? `${lead}<${tag} data-change="${change}">${core}</${tag}>${trail}`
        : op === "insert"
          ? safe
          : "";
    }
  };
  for (const part of parts) {
    if (part.op === "equal") inChange = false;
    else if (!inChange) {
      inChange = true;
      change++;
    }
    const lines = part.text.split("\n");
    lines.forEach((line, index) => {
      if (index > 0) {
        // A paragraph break inside a change is itself part of the change.
        paragraphs.push(current);
        current = "";
      }
      push(part.op, line);
    });
  }
  paragraphs.push(current);
  return paragraphs
    .filter((p) => p !== "")
    .map((p) => `<p>${p}</p>`)
    .join("");
}
