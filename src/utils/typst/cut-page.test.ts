import { expect, test } from "bun:test";
import { cutPage } from "./cut-page";

const drawing = (inside: string) =>
  `<svg style="overflow: visible;" class="typst-doc" viewBox="0 0 612 1584" width="612" height="1584" data-width="612" data-height="1584"><g class="typst-page" data-dummy="1" data-tid="a"></g><g class="typst-page" data-tid="b">${inside}</g></svg>`;

test("one page is cut out at its own size", () => {
  const page = cutPage(drawing("<g/>"), 792, { width: 612, height: 792 });
  expect(page).toStartWith(
    '<svg style="overflow: hidden;" class="typst-doc" viewBox="0 792 612 792" width="612" height="792">',
  );
  expect(page.match(/typst-page/g)).toHaveLength(1);
});

test("a picture of a page shows neither link areas nor the words to select", () => {
  const note =
    '<use href="#one"/><a xlink:href="#" onclick="handleTypstLocation(this, 1, 36, 731.17); return false"><rect class="pseudo-link" width="3.8" height="20.25"></rect></a>';
  const words =
    '<g transform="scale(16,-16)"><foreignObject x="0"><h5:div class="tsel">Bell</h5:div></foreignObject></g>';
  const page = cutPage(drawing(note + words), 792, { width: 612, height: 792 });
  expect(page).toContain('<use href="#one"/>');
  expect(page).not.toMatch(/pseudo-link|foreignObject|tsel/);
});
