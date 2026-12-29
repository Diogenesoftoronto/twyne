import type { PartId } from "../../utils/design/fields";
import type { Design } from "../../utils/design/model";
import type { PressMark } from "../../utils/typst/press";

const PART_OF: Record<string, PartId> = {
  title: "opening",
  heading: "headings",
  paragraph: "type",
  verse: "paragraph",
  break: "breaks",
  code: "figures",
  table: "figures",
  picture: "figures",
};

/** The drawer that sets whatever stands at a point on a page, in points. */
export function partAt(
  design: Design,
  marks: readonly PressMark[],
  page: { index: number; width: number; height: number },
  x: number,
  y: number,
): PartId {
  const { top, bottom, inside, outside, facing } = design.page;
  const left = facing && page.index % 2 === 1 ? outside : inside;
  const right = facing && page.index % 2 === 1 ? inside : outside;
  if (y < top - 4 || y > page.height - bottom + 4) return "furniture";
  if (x < left - 4 || x > page.width - right + 4) return "page";
  const starts = marks.filter((mark) => mark.kind in PART_OF);
  let found: PressMark | undefined;
  for (const mark of starts) {
    if (mark.page - 1 > page.index) break;
    if (mark.page - 1 < page.index) found = mark;
    // In a later column everything further up the page has already ended.
    else if (mark.y <= y + 2 && mark.x <= x + 24) found = mark;
  }
  return PART_OF[(found ?? starts[0])?.kind ?? "paragraph"] ?? "type";
}

/** The first page, counted from 0, that has something of this kind. */
export function pageWith(
  marks: readonly PressMark[],
  part: PartId,
): number | null {
  const mark = marks.find((item) => PART_OF[item.kind] === part);
  return mark ? mark.page - 1 : null;
}
