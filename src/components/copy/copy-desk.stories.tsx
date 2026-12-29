import {
  component$,
  useSignal,
  useStyles$,
  useVisibleTask$,
} from "@qwik.dev/core";
import type { Meta, StoryObj } from "storybook-framework-qwik";
import type { Pencil } from "../../utils/copy-desk/signs";
import { startCopyDesk } from "./copy-desk";
import { CopyPanel } from "./copy-panel";
import { CopySlip } from "./copy-slip";
import { marked, Sign } from "./marks";
import marks from "./marks.css?inline";

const FULL = `<h1>The Glass Harbour</h1><p>The river carried the town’s memory down to the sea. Their was no one on the quay when Mara arrived, and the the lamps had already been lit by somebody.</p><p>“I could of sworn it was locked,” Tom said. He looked at the door, then at his hands, then at the door again. It was a absolutely enormous door.</p><p>In order to understand what had happened, she needed to go back to the begining. The ledger was very important, and the important thing about the ledger was that nobody important had read it.</p>`;
const CLEAN = `<h1>The Glass Harbour</h1><p>The river carried the town’s memory down to the sea. Nobody was on the quay when Mara arrived.</p><p>“I locked it,” Tom said. He looked at the door, then at his hands.</p>`;

/** A page, and the board beside it, with a real editor and a real reading. */
const Desk = component$<{ html: string; readOnly: boolean }>((props) => {
  const page = useSignal<HTMLElement>();
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track, cleanup }) => {
    const { html, readOnly } = track(() => ({ ...props }));
    let gone = false;
    let stop = () => {};
    cleanup(() => {
      gone = true;
      stop();
    });
    const [{ Editor }, { StarterKit }] = await Promise.all([
      import("@tiptap/core"),
      import("@tiptap/starter-kit"),
    ]);
    if (gone || !page.value) return;
    const editor = new Editor({
      element: page.value,
      extensions: [StarterKit],
      content: html,
      editable: !readOnly,
    });
    const close = startCopyDesk(editor, { folioId: "storybook", readOnly });
    stop = () => {
      close();
      editor.destroy();
    };
  });
  return (
    <main style="display: grid; grid-template-columns: minmax(0, 1fr) 29rem; height: 100vh;">
      <div
        ref={page}
        class="twyne-editor"
        style="overflow: auto; padding: 3rem 3rem 3rem 5rem;"
      />
      <CopyPanel active readOnly={props.readOnly} />
      <CopySlip />
    </main>
  );
});

const meta = {
  title: "CopyDesk/Desk",
  component: Desk,
  parameters: { layout: "fullscreen" },
  args: { html: FULL, readOnly: false },
} satisfies Meta<typeof Desk>;

export default meta;
type Story = StoryObj<typeof Desk>;

/** Press a mark for the slip, or F7 in the app for the next one. */
export const AtWork: Story = {};
/** Nothing to put right. */
export const CleanCopy: Story = { args: { html: CLEAN } };
/** Someone else's piece: the marks can be read, and nothing can be changed. */
export const ReadOnly: Story = { args: { readOnly: true } };

const MARKS: [Pencil, string, string, string, string][] = [
  ["red", "spelling", "Spelling", "the begining", "the beginning"],
  ["red", "twice", "Said twice", "and the the lamps", "and the lamps"],
  ["red", "capital", "Capital", "on monday", "on Monday"],
  ["red", "said-capital", "Small letter", "He said", "he said"],
  ["red", "one-word", "One word", "every where", "everywhere"],
  ["red", "two-words", "Two words", "alot", "a lot"],
  ["red", "missing-word", "A word is missing", "one the few", "one of the few"],
  ["red", "opening-comma", "Comma", "However she", "However, she"],
  ["red", "could-of", "Verb", "could of sworn", "could have sworn"],
  ["blue", "wordy", "Wordy", "in order to see", "to see"],
  ["blue", "stronger", "A weak word", "very important", "vital"],
  ["blue", "filler", "Could go", "really quite late", ""],
];

/** Every mark the desk makes: struck out, written in, joined, parted. */
const Marks = component$(() => {
  useStyles$(marks);
  return (
    <main style="display: grid; grid-template-columns: auto auto; gap: 1.4rem 1rem; justify-content: start; align-items: baseline; padding: 2.5rem; font: 400 1.1rem/1.6 var(--font-serif);">
      {MARKS.map(([pencil, code, title, text, fix]) => (
        <div key={code} data-pencil={pencil} style="display: contents;">
          <span style="justify-self: end;">
            <Sign note={{ code, title }} />
          </span>
          <span>{marked(text, fix)}</span>
        </div>
      ))}
    </main>
  );
});
export const TheMarks: Story = { render: () => <Marks /> };
