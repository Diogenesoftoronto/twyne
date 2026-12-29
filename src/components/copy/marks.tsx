import type { JSXOutput } from "@qwik.dev/core";
import { strokesFor, type Stroke } from "../../utils/copy-desk/edits";
import type { DeskNote } from "../../utils/copy-desk/notes";
import { signOf } from "../../utils/copy-desk/signs";

/** A sentence of the desk's own; what it quotes from the text is in italics. */
export const said = (line: string): JSXOutput[] =>
  line
    .split("*")
    .map((part, n) =>
      n % 2 ? <em key={n}>{part}</em> : <>{part.replace(/'/g, "’")}</>,
    );

/** Longer than this, what is put in is set after the words it stands for. */
const OVER = 18;

const oneStroke = (stroke: Stroke, n: number): JSXOutput => {
  /** The first words of a line keep what is above them inside it. */
  const over = n ? "proof-over" : "proof-over is-first";
  switch (stroke.mark) {
    case "kept":
      return <span key={n}>{stroke.text}</span>;
    case "out":
      return (
        <s key={n} class="proof-out">
          {stroke.text}
        </s>
      );
    case "in":
      return stroke.text.length > OVER ? (
        <ins key={n} class="proof-put">
          {stroke.text}
        </ins>
      ) : (
        <span key={n} class={over}>
          <i class="proof-caret" aria-hidden="true" />
          <ins class="proof-put">{stroke.text.trim()}</ins>
        </span>
      );
    case "for":
      return stroke.put.length > Math.max(OVER, stroke.text.length + 6) ? (
        <span key={n}>
          <s class="proof-out">{stroke.text}</s>{" "}
          <ins class="proof-put">{stroke.put}</ins>
        </span>
      ) : (
        <span key={n} class={over}>
          <s class="proof-out">{stroke.text}</s>
          <ins class="proof-put">{stroke.put}</ins>
        </span>
      );
    case "capital":
    case "small": {
      const [letter] = stroke.text;
      return (
        <span key={n}>
          <span class={over}>
            <span class={`proof-${stroke.mark}`}>{letter}</span>
            <ins class="proof-put">{[...stroke.put][0]}</ins>
          </span>
          {stroke.text.slice(letter.length)}
        </span>
      );
    }
    case "part":
      return <i key={n} class="proof-part" aria-hidden="true" />;
    case "close":
      return (
        <i key={n} class="proof-close" aria-hidden="true">
          {stroke.text}
        </i>
      );
  }
};

/** Words of the text with a copy editor's marks on them. */
export const marked = (text: string, fix: string): JSXOutput[] =>
  strokesFor(text, fix).map(oneStroke);

/** What is written in the margin, ringed so that nobody sets it in type. */
export const Sign = ({ note }: { note: Pick<DeskNote, "code" | "title"> }) => (
  <span class="proof-sign" title={note.title}>
    <span>{signOf(note.code)}</span>
  </span>
);

/** Dots under a word say: let it stand. The word itself says it in Latin. */
export const Stet = () => <span class="proof-stet">stet</span>;
