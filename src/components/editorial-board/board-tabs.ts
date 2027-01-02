import type { EditorialBoardTab } from "./editorial-board-overlay";

/**
 * The Editorial Board's tabs, shared by the live editor
 * (`src/routes/editor/index.tsx`) and the landing preview
 * (`src/components/landing/workspace-preview.tsx`).
 *
 * One list so the preview can never silently drop, rename, or reorder a
 * tab the room actually has. Add a tab here and both surfaces follow.
 */
export const BOARD_TABS: EditorialBoardTab[] = [
  {
    id: "personas",
    numeral: "I",
    label: "Room",
    kicker: "Editors in residence",
    accent: "var(--color-vermilion)",
  },
  {
    id: "rubric",
    numeral: "II",
    label: "Rubric",
    kicker: "Dept. of Rigor",
    accent: "var(--color-ink-light)",
  },
  {
    id: "comments",
    numeral: "III",
    label: "Marginalia",
    kicker: "Notes in the margin",
    accent: "var(--color-mustard)",
  },
  {
    id: "citations",
    numeral: "IV",
    label: "Apparatus",
    kicker: "Sources & sourcerers",
    accent: "var(--color-periwinkle)",
  },
  {
    id: "tools",
    numeral: "V",
    label: "Tools",
    kicker: "Copy desk & writing checks",
    accent: "var(--color-vermilion-2)",
  },
  {
    id: "history",
    numeral: "VI",
    label: "Versions",
    kicker: "Version history",
    accent: "var(--color-sage)",
  },
];

/** Joins the others once a piece has something on its story wall. */
export const STORY_TAB: EditorialBoardTab = {
  id: "story",
  numeral: "VII",
  label: "Story",
  kicker: "The scene at the caret",
  accent: "var(--color-vermilion)",
};

/** Joins the others once a scene has a place drawn for it. */
export const SET_TAB: EditorialBoardTab = {
  id: "set",
  numeral: "VIII",
  label: "Set",
  kicker: "The plan at the caret",
  accent: "var(--color-sage)",
};
