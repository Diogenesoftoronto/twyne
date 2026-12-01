import { component$ } from "@qwik.dev/core";
import { userEvent, within } from "storybook/test";
import type { Meta, StoryObj } from "storybook-framework-qwik";
import type { PersonaFeedback } from "../../types";
import { savePersonaNoteLocally } from "../../utils/convex-sync";
import {
  fixtureTime,
  ModalCardStage,
  passage,
} from "../editor/modal-card.fixtures";
import { PersonasPanel } from "./personas-panel";

const folioId = "storybook-persona-note-sheet";
const filedNote: PersonaFeedback = {
  noteId: "storybook-filed-note",
  personaId: "scholar",
  personaName: "Professeur Athenæum",
  personaColor: "var(--color-persona-scholar)",
  feedback:
    "The library's history hinges on this claim. A city ordinance or a contemporary account would give it weight. Can you show when the policy began and who could use the room?\n\nThe claim will read more clearly once you place it beside a specific record from the period.",
  anchor: passage,
  timestamp: fixtureTime,
  type: "critique",
};
const passingNote: PersonaFeedback = {
  ...filedNote,
  noteId: "storybook-passing-note",
  personaId: "reader",
  personaName: "Le Lecteur",
  personaColor: "var(--color-persona-reader)",
  feedback:
    "The sentence makes me want to see the room. Follow one reader through the door and give them something to do before you tell us why the library matters.\n\nI would turn the page to find out who takes the chair by the window.",
  type: "perspective",
  origin: "background",
};

const NoteSheetPreview = component$(() => (
  <ModalCardStage
    status="Sample editorial note"
    onReset$={() => window.location.reload()}
  >
    <aside style="width: min(100%, 25rem); height: calc(100dvh - 3rem); margin-inline-start: auto;">
      <PersonasPanel activeFolioId={folioId} brief={null} />
    </aside>
  </ModalCardStage>
));

const meta = {
  title: "Editor/PersonaNoteSheet",
  component: NoteSheetPreview,
  parameters: { layout: "fullscreen", note: filedNote },
  loaders: [
    async ({ parameters }) => {
      await savePersonaNoteLocally(
        parameters.note as PersonaFeedback,
        null,
        folioId,
      );
      return {};
    },
  ],
  play: async ({ canvasElement, parameters }) => {
    const note = parameters.note as PersonaFeedback;
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole(
        "button",
        { name: `Open the full note from ${note.personaName}` },
        { timeout: 10_000 },
      ),
    );
    const sheet = within(await canvas.findByRole("dialog"));
    if (typeof parameters.replyDraft === "string") {
      await userEvent.click(sheet.getByRole("button", { name: "Reply" }));
      const reply = await sheet.findByRole("textbox", {
        name: `Reply to ${note.personaName}`,
      });
      if (parameters.replyDraft) {
        await userEvent.click(reply);
        await userEvent.paste(parameters.replyDraft);
      }
    }
  },
} satisfies Meta<typeof NoteSheetPreview>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FiledNote: Story = {};
export const FiledReply: Story = {
  parameters: { replyDraft: "" },
};
export const PassingReply: Story = {
  parameters: { note: passingNote, replyDraft: "" },
};
export const NarrowReply: Story = {
  parameters: { replyDraft: "I’ll look up when the policy took effect." },
  globals: { viewport: { value: "compactPhone", isRotated: false } },
};
