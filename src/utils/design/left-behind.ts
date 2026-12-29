/** What a file or a page cannot take along of a piece's look, in few words. */
import type { LayoutSettings } from "../../types";
import { loadFolioContentSnapshotFromIdb } from "../idb";
import { opensInWord, shippedFace, type Face } from "./faces";
import { ROLES, type Design } from "./model";
import { usedFaces } from "./page";
import type { PrintDesign } from "./payload";
import { loadLadder, printLook } from "./store";

export interface LeftBehind {
  docx: string;
  words: string;
  /** On the page Twyne publishes. */
  online: string;
  /** On a site of the writer's own. */
  elsewhere: string;
}

const listed = (names: string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
    : names[0];

/** The typefaces Word has to find on the computer that opens the file. */
export function facesToInstall(
  design: Design,
  own: readonly Face[] = [],
): string[] {
  const set = new Set(
    ROLES.filter((role) => role !== "mono").map((role) => design.type[role]),
  );
  return usedFaces(design, own)
    .filter((face) => set.has(face.id) && !opensInWord(face))
    .map((face) => face.family);
}

/** House fonts stay on this device, and an address off a public page. */
export function keptOffline({ design, own, words }: PrintDesign): string {
  const faces = usedFaces(design, own).filter((face) => face.own);
  const names = [...new Set(faces.map((face) => shippedFace(face).label))];
  const address =
    words.lines?.length &&
    (design.opening.contact || design.letterhead.place !== "none");
  return [
    faces.length
      ? `${listed(faces.map((face) => face.label))} ${faces.length > 1 ? "stay" : "stays"} on this device. The page uses ${listed(names)}.`
      : "",
    address ? "Your address stays off the page." : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Null when nobody chose a look for this piece: then nothing is lost. */
export async function leftBehind(
  folioId: string | null,
  layout: LayoutSettings | undefined,
): Promise<LeftBehind | null> {
  const [ladder, content] = await Promise.all([
    loadLadder(folioId),
    folioId ? loadFolioContentSnapshotFromIdb(folioId) : null,
  ]);
  const print = printLook(ladder, layout, content?.kit);
  const { asked, design, own } = print;
  if (!asked) return null;
  const faces = facesToInstall(design, own);
  return {
    docx: faces.length
      ? `The reader needs ${listed(faces)} on their computer.`
      : "",
    words: "Words only. The design stays here.",
    online: keptOffline(print),
    elsewhere: "The design stays here; your site sets the piece its own way.",
  };
}
