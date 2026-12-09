/**
 * A full-page preview of what restoring a version would change, played as it
 * would happen: removed words strike through, new words write in, one change
 * after another. Long unchanged stretches fold away so the changes are what
 * the eye lands on.
 *
 * Plain DOM in a native <dialog>, like the shared-review sheet: nothing about
 * the manuscript is serialized into the Qwik page, and all text is escaped.
 */
import {
  diffParagraphs,
  diffToHtml,
  htmlParagraphs,
  summarizeDiff,
} from "../../utils/text-diff";
import styles from "./diff-preview.css?inline";

export interface DiffPreviewOptions {
  /** e.g. "Checkpoint · 12/8/2026, 9:15 PM" */
  title: string;
  /** The manuscript as it stands now. */
  currentHtml: string;
  /** The version being previewed. */
  candidateHtml: string;
  restoreLabel?: string;
  /** Resolve true when the restore went through. */
  onRestore?: () => Promise<boolean | void>;
}

/** Changes animated one by one; any beyond this appear together at the end. */
const MAX_STAGED = 24;
const STEP_MS = 420;
/** Unchanged paragraphs kept on each side of a change. */
const CONTEXT = 1;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function plural(n: number, word: string) {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

/** Fold runs of unchanged paragraphs, keeping a little context around changes. */
function foldUnchanged(body: HTMLElement) {
  const paragraphs = Array.from(body.children) as HTMLElement[];
  const changed = paragraphs.map((p) => !!p.querySelector("ins, del"));
  const keep = changed.map((_, i) => {
    for (let d = -CONTEXT; d <= CONTEXT; d++) if (changed[i + d]) return true;
    return false;
  });
  let i = 0;
  while (i < paragraphs.length) {
    if (keep[i]) {
      if (changed[i]) paragraphs[i].classList.add("is-changed");
      i++;
      continue;
    }
    const start = i;
    while (i < paragraphs.length && !keep[i]) i++;
    const run = paragraphs.slice(start, i);
    if (run.length < 3) continue;
    const fold = el("button", "diff-preview__fold");
    fold.type = "button";
    fold.textContent = `${plural(run.length, "unchanged paragraph")}`;
    run.forEach((p) => (p.hidden = true));
    fold.addEventListener("click", () => {
      run.forEach((p) => (p.hidden = false));
      fold.remove();
    });
    run[0].before(fold);
  }
}

export function showDiffPreview(options: DiffPreviewOptions): Promise<void> {
  if (!document.getElementById("diff-preview-styles")) {
    const style = el("style");
    style.id = "diff-preview-styles";
    style.textContent = styles;
    document.head.append(style);
  }
  const parts = diffParagraphs(
    htmlParagraphs(options.currentHtml),
    htmlParagraphs(options.candidateHtml),
  );
  const summary = summarizeDiff(parts);
  const reduceMotion =
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  return new Promise((resolve) => {
    const dialog = el("dialog", "diff-preview");
    const titleId = `diff-preview-${crypto.randomUUID()}`;
    dialog.setAttribute("aria-labelledby", titleId);

    const header = el("header", "diff-preview__header");
    const heading = el("div");
    heading.append(
      el("p", "diff-preview__kicker", "Preview"),
      Object.assign(el("h2", "", options.title), { id: titleId }),
    );
    const stats = el("p", "diff-preview__stats");
    if (summary.changes === 0) stats.textContent = "Same text as now";
    else {
      stats.append(
        el("span", "", plural(summary.changes, "change")),
        el("span", "diff-preview__plus", `+${summary.wordsAdded.toLocaleString()}`),
        el("span", "diff-preview__minus", `−${summary.wordsRemoved.toLocaleString()}`),
      );
    }
    header.append(heading, stats);

    const tools = el("div", "diff-preview__tools");
    const modes = el("div", "diff-preview__modes");
    modes.setAttribute("role", "group");
    modes.setAttribute("aria-label", "View");
    const modeButton = (label: string, mode: "changes" | "result") => {
      const b = el("button", "", label);
      b.type = "button";
      b.setAttribute("aria-pressed", String(mode === "changes"));
      b.addEventListener("click", () => {
        page.classList.toggle("is-result", mode === "result");
        modes
          .querySelectorAll("button")
          .forEach((n) => n.setAttribute("aria-pressed", String(n === b)));
      });
      modes.append(b);
    };
    modeButton("Changes", "changes");
    modeButton("Result", "result");
    const replay = el("button", "diff-preview__replay", "Replay");
    replay.type = "button";
    tools.append(modes, replay);

    const page = el("article", "diff-preview__page");
    page.innerHTML = summary.changes
      ? diffToHtml(parts)
      : "<p class=\"diff-preview__same\">This version has the same text as the manuscript on the page.</p>";
    foldUnchanged(page);

    const footer = el("footer", "diff-preview__footer");
    const legend = el("p", "diff-preview__legend");
    legend.append(
      el("ins", "", "added"),
      document.createTextNode(" "),
      el("del", "", "removed"),
      document.createTextNode(" if you restore"),
    );
    const actions = el("div", "diff-preview__actions");
    const keep = el("button", "btn-paper", "Keep current");
    keep.type = "button";
    actions.append(keep);
    let restore: HTMLButtonElement | null = null;
    if (options.onRestore && summary.changes) {
      restore = el("button", "btn-press", options.restoreLabel ?? "Restore this version");
      restore.type = "button";
      actions.append(restore);
    }
    footer.append(legend, actions);

    dialog.append(header, tools, page, footer);
    document.body.append(dialog);

    const timers: number[] = [];
    const finish = () => {
      timers.forEach((t) => clearTimeout(t));
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve();
    };

    /** Play the changes in reading order. */
    const play = () => {
      timers.forEach((t) => clearTimeout(t));
      timers.length = 0;
      const marks = Array.from(page.querySelectorAll<HTMLElement>("[data-change]"));
      if (reduceMotion || !marks.length) {
        marks.forEach((m) => m.classList.add("is-played"));
        return;
      }
      page.classList.add("is-staging");
      marks.forEach((m) => m.classList.remove("is-played"));
      const count = Math.max(...marks.map((m) => Number(m.dataset.change)), 0) + 1;
      const first = marks[0];
      first.closest("p")?.scrollIntoView({ block: "center" });
      for (let k = 0; k < count; k++) {
        const at = Math.min(k, MAX_STAGED) * STEP_MS + 300;
        timers.push(
          window.setTimeout(() => {
            page
              .querySelectorAll<HTMLElement>(`[data-change="${k}"]`)
              .forEach((m) => m.classList.add("is-played"));
          }, at),
        );
      }
      timers.push(
        window.setTimeout(
          () => page.classList.remove("is-staging"),
          Math.min(count, MAX_STAGED) * STEP_MS + 1200,
        ),
      );
    };

    replay.addEventListener("click", play);
    keep.addEventListener("click", finish);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish();
    });
    restore?.addEventListener("click", async () => {
      if (!restore || !options.onRestore) return;
      restore.disabled = true;
      keep.disabled = true;
      restore.textContent = "Restoring…";
      try {
        const ok = await options.onRestore();
        if (ok !== false) finish();
        else {
          restore.disabled = false;
          keep.disabled = false;
          restore.textContent = options.restoreLabel ?? "Restore this version";
        }
      } catch {
        finish();
      }
    });

    dialog.showModal();
    play();
  });
}
