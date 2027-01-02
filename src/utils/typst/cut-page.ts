import type { PageSize } from "./protocol";

/**
 * Keep one page of a drawing that has empty places for all the others. The
 * layer of selectable words goes too, for a picture would show it as type, and
 * so do the areas over links, which it would show as black bars.
 */
export function cutPage(svg: string, top: number, size: PageSize): string {
  return svg
    .replace(/^[^<]*/, "")
    .replace(/<g class="typst-page"[^>]*data-dummy="1"[^>]*><\/g>/g, "")
    .replace(
      /<g transform="scale\([^"]*\)"><foreignObject[\s\S]*?<\/foreignObject><\/g>/g,
      "",
    )
    .replace(/<a [^>]*><rect class="pseudo-link"[^>]*><\/rect><\/a>/g, "")
    .replace(/ data-tid="[^"]*"/g, "")
    .replace(/^<svg[^>]*>/, (open) =>
      open
        .replace(
          / viewBox="[^"]*"/,
          ` viewBox="0 ${top} ${size.width} ${size.height}"`,
        )
        .replace(/ width="[^"]*"/, ` width="${size.width}"`)
        .replace(/ height="[^"]*"/, ` height="${size.height}"`)
        .replace(/ data-(?:width|height)="[^"]*"/g, "")
        .replace("overflow: visible", "overflow: hidden"),
    );
}
