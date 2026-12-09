/** Mirror the mobile botanical crops from the completed p5 frame.
 * The sketch owns the clock; the margins don't start another render loop. */
export function mirrorGardenMargins(
  host: HTMLElement,
  source: HTMLCanvasElement,
  signal: AbortSignal,
): (() => void) | undefined {
  if (signal.aborted) return;

  const mobile = window.matchMedia("(max-width: 600px)");
  const copies: { crop: HTMLElement; ctx: CanvasRenderingContext2D }[] = [];

  const remove = () => {
    for (const { crop } of copies) crop.remove();
    copies.length = 0;
  };
  const sync = () => {
    remove();
    if (!mobile.matches || signal.aborted) return;

    for (const side of ["left", "right"]) {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      const crop = document.createElement("span");
      crop.className = "hero-engraving__print-margin";
      crop.dataset.side = side;
      crop.setAttribute("aria-hidden", "true");
      crop.append(canvas);
      host.append(crop);
      copies.push({ crop, ctx });
    }
  };
  sync();
  mobile.addEventListener("change", sync, { signal });
  signal.addEventListener("abort", remove, { once: true });

  return () => {
    for (const { ctx } of copies) {
      const canvas = ctx.canvas;
      if (canvas.width !== source.width || canvas.height !== source.height) {
        canvas.width = source.width;
        canvas.height = source.height;
      }
      // Replace the entire previous frame, including cleared transparent ink.
      ctx.globalCompositeOperation = "copy";
      ctx.drawImage(source, 0, 0);
    }
  };
}
