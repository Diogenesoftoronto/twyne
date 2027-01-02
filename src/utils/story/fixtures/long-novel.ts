import { makeAnchor } from "../anchors";
import { chapterFromHtml } from "../text";
import { emptyStory, type StoryFile, type StoryItem } from "../types";

/** Not a story: 100 scenes, 40 people and 300 filed things, to hold the wall to. */
export function longNovel() {
  const scene = (n: number) =>
    `<p>Scene ${n} opens on the quay, and Person ${n % 40} walks in from Place ${n % 12}, with Person ${(n * 7) % 40} behind.</p>${`<p>${"The tide went out and came back again while they talked of money. ".repeat(18)}</p>`.repeat(4)}<p>Mark ${n} lay on the table where anyone could see it.</p>`;
  const htmlOf = (c: number) =>
    Array.from({ length: 4 }, (_, s) => scene(c * 4 + s)).join("<hr>");
  const long = Array.from({ length: 25 }, (_, c) =>
    chapterFromHtml(`ch${c}`, `Chapter ${c + 1}`, htmlOf(c)),
  );
  const people = Array.from({ length: 40 }, (_, i) => ({
    id: `p${i}`,
    kind: "person" as const,
    name: `Person ${i}`,
    aliases: [],
    updatedAt: 1,
  }));
  const places = Array.from({ length: 12 }, (_, i) => ({
    id: `l${i}`,
    kind: "place" as const,
    name: `Place ${i}`,
    aliases: [],
    updatedAt: 1,
  }));
  const items: StoryItem[] = Array.from({ length: 300 }, (_, i) => {
    const s = i % 100;
    const chapter = long[Math.floor(s / 4)];
    const words =
      i % 2 ? `Mark ${s} lay on the table` : `Scene ${s} opens on the quay`;
    const at = chapter.text.indexOf(words);
    const tellings = [
      {
        id: `t${i}`,
        how: (i % 3 ? "shows" : "hints") as "shows" | "hints",
        anchor: makeAnchor(chapter.folio, chapter.text, at, at + words.length),
        who: [`p${i % 40}`],
      },
    ];
    return i % 2
      ? {
          id: `i${i}`,
          kind: "happening",
          label: `Happening ${i}`,
          who: [`p${i % 40}`, `p${(i * 7) % 40}`],
          where: `l${i % 12}`,
          when: { from: i * 60, to: i * 60 + 20 },
          causes: i > 2 ? [`i${i - 2}`] : undefined,
          tellings,
          createdAt: 1,
          updatedAt: 1,
        }
      : {
          id: `i${i}`,
          kind: "clue",
          label: `Clue ${i}`,
          tellings,
          createdAt: 1,
          updatedAt: 1,
        };
  });
  const file: StoryFile = { ...emptyStory(), items };
  return {
    title: "The Long Novel",
    chapters: long.map((c, i) => ({
      folio: c.folio,
      title: c.title,
      html: htmlOf(i),
    })),
    names: [...people, ...places],
    file,
  };
}
