import type { Meta, StoryObj } from "storybook-framework-qwik";
import { WorkspacePreview } from "./workspace-preview";

/**
 * The writing room as a working copy: every board tab, folio, editor, and
 * rail toggle is clickable, all against canned data. The per-tab stories
 * open the room on each board tab the way a visitor would find it.
 */
const meta = {
  title: "Landing/WorkspacePreview",
  component: WorkspacePreview,
  decorators: [
    (Story) => (
      <div class="w-[72rem] max-w-[calc(100vw-2rem)]">
        <div style="height: 46rem;">{Story()}</div>
      </div>
    ),
  ],
  argTypes: {
    initialTab: {
      control: "select",
      options: [
        "personas",
        "rubric",
        "comments",
        "citations",
        "tools",
        "history",
      ],
    },
    initialFolioId: {
      control: "select",
      options: ["folio-1", "folio-2", "folio-3"],
    },
    drawerOpen: { control: "boolean" },
    panelOpen: { control: "boolean" },
  },
} satisfies Meta<typeof WorkspacePreview>;

export default meta;
type Story = StoryObj<typeof WorkspacePreview>;

/** The full room: drawer, manuscript with the cast's marks, and the Cast. */
export const Default: Story = {};

/** The Rubric tab: the B+ grade and its four criteria. */
export const RubricTab: Story = {
  args: { initialTab: "rubric" },
};

/** The Marginalia tab: the cast's notes, anchored on the page. */
export const MarginaliaTab: Story = {
  args: { initialTab: "comments" },
};

/** The Apparatus tab: sources, checked. */
export const ApparatusTab: Story = {
  args: { initialTab: "citations" },
};

/** The Tools tab: the copy desk and the writing checks. */
export const ToolsTab: Story = {
  args: { initialTab: "tools" },
};

/** The Versions tab: the revision history behind the draft. */
export const VersionsTab: Story = {
  args: { initialTab: "history" },
};

/** Folio II open: the manuscript switches to the research notes. */
export const ResearchNotes: Story = {
  args: { initialFolioId: "folio-2" },
};

/** Before the editors have read: no marks, no grade, nothing checked. */
export const Unread: Story = {
  args: { moments: [] },
};

/** Both rails closed: the manuscript takes the full width. */
export const RailsClosed: Story = {
  args: { drawerOpen: false, panelOpen: false },
};

/** Phone width: one column at a time, here the board. */
export const Phone: Story = {
  args: { pane: "board", initialTab: "rubric" },
  decorators: [
    (Story) => (
      <div class="w-[390px]">
        <div style="height: 40rem;">{Story()}</div>
      </div>
    ),
  ],
};
