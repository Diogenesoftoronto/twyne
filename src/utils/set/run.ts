/** Going through a scene line after line, at the pace it would be read. */
import type { PageLine } from "./page";

const LETTERS_A_SECOND = 17;

/** How long a line stays up, in milliseconds. */
export const stays = (text: string): number =>
  Math.max(1100, 350 + (text.length / LETTERS_A_SECOND) * 1000);

/** The voice on this device reads no more than about this much at a time. */
const LONGEST = 2800;

export interface Paragraph {
  text: string;
  lines: { n: number; from: number }[];
}

/** What is handed to a voice: a paragraph at a time, so it is not read in bits. */
export function paragraphs(lines: readonly PageLine[]): Paragraph[] {
  const all: (Paragraph & { block: PageLine["block"] })[] = [];
  for (const { n, text, block } of lines) {
    const last = all[all.length - 1];
    if (last?.block !== block || last.text.length + text.length > LONGEST)
      all.push({ block, text, lines: [{ n, from: 0 }] });
    else {
      last.lines.push({ n, from: last.text.length + 1 });
      last.text += ` ${text}`;
    }
  }
  return all.map(({ text, lines }) => ({ text, lines }));
}

/** The line a voice has come to, by how much of the paragraph is behind it. */
export function lineAt(paragraph: Paragraph, share: number): number {
  const at = Math.max(0, Math.min(1, share)) * paragraph.text.length;
  return paragraph.lines.filter(({ from }) => from <= at).at(-1)!.n;
}
