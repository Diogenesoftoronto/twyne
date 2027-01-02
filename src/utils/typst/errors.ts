import { TYPST_PARAGRAPH_PREFIX } from "./document";
import type { TypstDiagnostic } from "./protocol";

/** The line just before the author's file in every typeset document. */
export const TYPST_SOURCE_MARKER = "// twyne:source";

/** A compiler error placed in the author's file: one-based lines and columns. */
export interface TypstSourceError {
  message: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}
export class TypstCompileError extends Error {
  constructor(
    message: string,
    readonly errors: TypstSourceError[],
    /** Paths of the pictures the compiler could not read. */
    readonly damaged: readonly string[] = [],
  ) {
    super(message);
  }
}

/**
 * Translate compiler ranges into the author's file, which starts on the line
 * after the marker. Errors inside packages or Twyne's template stay unplaced.
 */
export function sourceErrors(
  compiled: string,
  diagnostics: TypstDiagnostic[],
): TypstSourceError[] {
  const marker = compiled.indexOf(`\n${TYPST_SOURCE_MARKER}\n`);
  const offset =
    marker < 0 ? 0 : compiled.slice(0, marker).split("\n").length + 1;
  const lines = compiled.split("\n");
  const authorColumn = (line: number, column: number) => {
    const text = lines[line] ?? "";
    const prefix = text.indexOf(TYPST_PARAGRAPH_PREFIX);
    return (
      column +
      1 -
      (prefix >= 0 && column >= prefix + TYPST_PARAGRAPH_PREFIX.length
        ? TYPST_PARAGRAPH_PREFIX.length
        : 0)
    );
  };
  return diagnostics.flatMap((d) => {
    const range = /^(\d+):(\d+)-(\d+):(\d+)$/.exec(d.range);
    if (d.package || d.path !== "/main.typ" || !range) return [];
    const [line, column, endLine, endColumn] = range.slice(1).map(Number);
    if (line < offset) return [];
    return [
      {
        message: d.message,
        line: line - offset + 1,
        column: authorColumn(line, column),
        endLine: endLine - offset + 1,
        endColumn: authorColumn(endLine, endColumn),
      },
    ];
  });
}
