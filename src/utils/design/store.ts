/**
 * The House's livery, its mark and its own typefaces, on this device. They
 * keep records of their own beside the House: its synced record has a strict
 * shape. Every change is read, changed and written in one step, so two
 * windows cannot undo each other.
 */
import { listMetaFromIdb, loadMetaFromIdb, updateMetaInIdb } from "../idb";
import type { LayoutSettings } from "../../types";
import { collectionForFolio, type Collection } from "../house-model";
import { loadHouseState } from "../house-store";
import type { OwnFace } from "./faces";
import { isAsked } from "./layout";
import {
  cleanLivery,
  emptyLivery,
  pieceDesign,
  type Livery,
  type ResolvedDesign,
} from "./livery";
import { ownFace, type KeptFace } from "./own-faces";
import { lookOf, wordsOf, type PrintDesign } from "./payload";

export const LIVERY_CHANGED_EVENT = "twyne:livery-changed";
const LIVERY = "house-livery";
const LOGO = "house-logo";
const FACE = "house-face:";

const announce = () =>
  window.dispatchEvent(new CustomEvent(LIVERY_CHANGED_EVENT));

export async function loadLivery(): Promise<Livery> {
  return cleanLivery(await loadMetaFromIdb(LIVERY));
}

export async function changeLivery(
  change: (before: Livery) => Livery,
): Promise<Livery> {
  let next = emptyLivery();
  await updateMetaInIdb<Livery>(LIVERY, (before) => {
    next = cleanLivery({
      ...change(cleanLivery(before)),
      updatedAt: Date.now(),
    });
    return next;
  });
  announce();
  return next;
}

/* ── The mark ──────────────────────────────────────────────────────────── */

/** A picture as a data address: it prints, travels in a page and is kept. */
export const readPicture = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export const loadLogo = () => loadMetaFromIdb<string>(LOGO);
export async function saveLogo(address: string | null): Promise<void> {
  await updateMetaInIdb<string>(LOGO, () => address);
  announce();
}

/* ── Own typefaces ─────────────────────────────────────────────────────── */

export async function loadOwnFaces(): Promise<OwnFace[]> {
  return (await listMetaFromIdb<KeptFace>(FACE))
    .map(({ value }) => ownFace(value))
    .filter((face): face is OwnFace => face !== null)
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** Files of a family already kept are added to it; the same file replaces. */
export async function keepFace(face: KeptFace): Promise<void> {
  await updateMetaInIdb<KeptFace>(FACE + face.id, (before) => ({
    ...face,
    files: [
      ...(before?.files ?? []).filter(
        (file) => !face.files.some((added) => added.name === file.name),
      ),
      ...face.files,
    ],
  }));
  announce();
}

export async function dropFace(id: string): Promise<void> {
  await updateMetaInIdb<KeptFace>(FACE + id, () => null);
  announce();
}

/* ── One folio's look ──────────────────────────────────────────────────── */

/** Everything above a piece, read once. */
export interface Ladder {
  livery: Livery;
  houseName: string;
  collection: Pick<Collection, "id" | "name"> | null;
  own: OwnFace[];
  logo: string | null;
}

export async function loadLadder(
  folioId: string | null | undefined,
): Promise<Ladder> {
  const [livery, house, own, logo] = await Promise.all([
    loadLivery(),
    loadHouseState(),
    loadOwnFaces(),
    loadLogo(),
  ]);
  const collection = collectionForFolio(house, folioId);
  return {
    livery,
    houseName: house.house.name,
    collection: collection && { id: collection.id, name: collection.name },
    own,
    logo,
  };
}

export function resolveLook(
  ladder: Ladder,
  layout: LayoutSettings | null | undefined,
  kit: string | null | undefined,
): ResolvedDesign {
  const { livery, collection } = ladder;
  return lookOf({
    layout,
    kit,
    house: livery.house,
    collection: collection && livery.collections[collection.id],
  });
}

/** What an export of this piece carries. */
export function printLook(
  ladder: Ladder,
  layout: LayoutSettings | null | undefined,
  kit: string | null | undefined,
): PrintDesign {
  const look = resolveLook(ladder, layout, kit);
  return {
    design: look.design,
    asked: isAsked(look),
    words: wordsOf(layout, ladder.livery.identity, {
      house: ladder.houseName,
      series: ladder.collection?.name,
    }),
    cover: pieceDesign(layout?.design)?.cover,
    logo: ladder.logo,
    own: ladder.own,
  };
}
