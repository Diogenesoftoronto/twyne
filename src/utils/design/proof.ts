/** The pages of a finished PDF, line by line, as they were printed. */

export interface ProofLine {
  /** Points from the left edge, and from the top edge to the baseline. */
  x: number;
  y: number;
  width: number;
  size: number;
  text: string;
}

export interface ProofPage {
  width: number;
  height: number;
  lines: ProofLine[];
}

/** What PDF.js says about one run of text. */
export interface ProofRun {
  str: string;
  transform: number[];
  width: number;
}

/** Put runs back together that stand on one line. */
export function linesOf(
  runs: readonly ProofRun[],
  height: number,
): ProofLine[] {
  const lines: ProofLine[] = [];
  for (const { str, transform, width } of runs) {
    const [a, b, , , x, up] = transform;
    // Turned text is on a cover or a chart, never in a paragraph.
    if (!str.trim() || Math.abs(b) > 0.01 || a <= 0) continue;
    const y = height - up;
    const last = lines.at(-1);
    const gap = last ? x - last.x - last.width : 0;
    const raised =
      last && Math.min(a, last.size) < 0.85 * Math.max(a, last.size);
    if (
      last &&
      Math.abs(y - last.y) < (raised ? 0.6 : 0.2) * last.size &&
      gap > -0.3 * a &&
      gap < 2.5 * last.size
    ) {
      if (gap > 0.12 * a && !/\s$/.test(last.text)) last.text += " ";
      last.text += str;
      last.width = x + width - last.x;
      // A note's number stands higher and smaller; the line keeps its own.
      if (a > last.size) Object.assign(last, { size: a, y });
    } else lines.push({ x, y, width, size: a, text: str });
  }
  return lines;
}

interface PdfDocument {
  numPages: number;
  getPage(n: number): Promise<{
    getViewport(options: { scale: number }): { width: number; height: number };
    getTextContent(): Promise<{ items: unknown[] }>;
    cleanup(): unknown;
  }>;
}

export async function pagesOf(pdf: PdfDocument): Promise<ProofPage[]> {
  const pages: ProofPage[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const { width, height } = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    pages.push({ width, height, lines: linesOf(items as ProofRun[], height) });
    page.cleanup();
  }
  return pages;
}

export async function readProof(pdf: Blob): Promise<ProofPage[]> {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await pdf.arrayBuffer()),
  });
  try {
    return await pagesOf(await task.promise);
  } finally {
    await task.destroy();
  }
}
