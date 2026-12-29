/** Choosing a piece's design by name, for the panels beside the manuscript. */
import type { LayoutSettings } from "../../types";
import { PAGE_PATHS, pieceLayer, withPieceDesign } from "./layout";
import {
  pieceDesign,
  resolveDesign,
  takeUp,
  type DesignLayer,
  type PieceDesign,
} from "./livery";
import { difference, type Design } from "./model";
import { loadLadder, resolveLook, type Ladder } from "./store";
import { TEMPLATES } from "./templates";

interface Choice {
  value: string;
  label: string;
}
export interface DesignChoices {
  /** The choice that holds now. */
  value: string;
  /** Looks made by hand, then the one from above, then the templates. */
  designs: Choice[];
  /** The writer's saved designs. */
  kept: Choice[];
}

/** Looks made by hand this session, so that trying another loses none. */
const byHand = new Map<string, Map<string, PieceDesign>>();

export const layersOf = ({ livery, collection }: Ladder, kit: string) => ({
  kit,
  house: livery.house,
  collection: collection && livery.collections[collection.id],
});
const alike = (a: Design, b: Design) => !Object.keys(difference(a, b)).length;

export async function designChoices(
  folioId: string,
  layout: LayoutSettings,
  kit: string,
): Promise<DesignChoices> {
  const ladder = await loadLadder(folioId);
  const layers = layersOf(ladder, kit);
  const look = resolveLook(ladder, layout, kit);
  const above = resolveDesign({ ...layers, piece: null });
  const taken = (layer: DesignLayer) => {
    const wear = (piece: DesignLayer) => resolveDesign({ ...layers, piece });
    return wear(takeUp(layer, look.design, wear)).design;
  };
  const { designs } = ladder.livery;
  const templates = TEMPLATES.filter(
    ({ id, hidden }) =>
      !hidden && !(above.chosenAt === "template" && above.template.id === id),
  );
  const kept =
    look.chosenAt === "piece" &&
    designs.find(
      (item) => item.name === look.name && alike(taken(item), look.design),
    );
  const { template } = pieceLayer(layout);
  const said = Object.keys(difference(above.design, look.design));
  const value = kept
    ? `kept:${kept.id}`
    : template
      ? alike(taken({ template, changes: {} }), look.design)
        ? `template:${template}`
        : "changed"
      : // Paper and margins set in the folio are no design of its own.
        said.every((path) => PAGE_PATHS.has(path) || path.startsWith("page."))
        ? "above"
        : "changed";
  const mine = byHand.get(folioId) ?? new Map<string, PieceDesign>();
  const label = `${look.name}, changed here`;
  const own = pieceDesign(layout.design);
  if (value === "changed" && own) byHand.set(folioId, mine.set(label, own));
  return {
    value: value === "changed" ? `changed:${label}` : value,
    designs: [
      ...[...mine.keys()].map((name) => ({
        value: `changed:${name}`,
        label: name,
      })),
      {
        value: "above",
        label:
          above.chosenAt === "template" && !Object.keys(above.from).length
            ? above.name
            : `${above.chosenAt === "collection" ? ladder.collection?.name : "The House"}: ${above.name}`,
      },
      ...templates.map((template) => ({
        value: `template:${template.id}`,
        label: template.label,
      })),
    ],
    kept: designs.map(({ id, name }) => ({ value: `kept:${id}`, label: name })),
  };
}

/** `layout` with the chosen design in it. */
export async function chooseDesign(
  folioId: string,
  layout: LayoutSettings,
  kit: string,
  value: string,
): Promise<LayoutSettings> {
  const ladder = await loadLadder(folioId);
  const layers = layersOf(ladder, kit);
  const own = pieceDesign(layout.design);
  const words = { words: own?.words, cover: own?.cover };
  const [kind, id] = value.split(/:(.*)/);
  const mine = kind === "changed" && byHand.get(folioId)?.get(id);
  if (mine) return withPieceDesign(layout, { ...mine, ...words });
  const kept = ladder.livery.designs.find((item) => item.id === id);
  const layer: DesignLayer | null =
    kind === "template"
      ? { template: id, changes: {} }
      : kept
        ? { template: kept.template, name: kept.name, changes: kept.changes }
        : null;
  return withPieceDesign(layout, {
    ...words,
    ...(layer
      ? takeUp(layer, resolveLook(ladder, layout, kit).design, (piece) =>
          resolveDesign({ ...layers, piece }),
        )
      : { changes: {} }),
  });
}
