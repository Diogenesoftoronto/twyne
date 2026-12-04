import type { Meta, StoryObj } from "storybook-framework-qwik";
import { TOUR_STOPS, WorkspaceTour } from "./workspace-tour";

/**
 * The room tour. On the landing page it pins and the page scroll walks the
 * stops; in Storybook (no scroll engine) it is the static tour, driven by
 * the index, the arrows, and the room's own tabs and folios, with each
 * stop's second beat landing a moment after it opens.
 */
const meta = {
  title: "Landing/WorkspaceTour",
  component: WorkspaceTour,
  decorators: [
    (Story) => <div class="w-[min(1400px,calc(100vw-2rem))]">{Story()}</div>,
  ],
  argTypes: {
    initialStopId: {
      control: "select",
      options: TOUR_STOPS.map((stop) => stop.id),
    },
  },
} satisfies Meta<typeof WorkspaceTour>;

export default meta;
type Story = StoryObj<typeof WorkspaceTour>;

/** The tour opens on the manuscript, rails closed. */
export const Default: Story = {};

/** The dossier, slid into view in the drawer. */
export const DossierStop: Story = {
  args: { initialStopId: "dossier" },
};

/** The cast: marks on the page and Sceptique's note open beside them. */
export const CastStop: Story = {
  args: { initialStopId: "cast" },
};

/** The rubric, graded. */
export const RubricStop: Story = {
  args: { initialStopId: "rubric" },
};

/** The apparatus, its sources checked. */
export const ApparatusStop: Story = {
  args: { initialStopId: "apparatus" },
};

/** The tour at phone width: one column of the room at a time. */
export const Phone: Story = {
  args: { initialStopId: "rubric" },
  decorators: [(Story) => <div class="w-[390px]">{Story()}</div>],
};
