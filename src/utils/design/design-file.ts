/** A design as a file, to keep, send or bring to another House. */
import { isKnownFace, type Face } from "./faces";
import { cleanLayer, type DesignLayer, type SavedDesign } from "./livery";

const KIND = "twyne-design";

export function writeDesignFile(design: DesignLayer & { name: string }): Blob {
  const { name, template, changes } = design;
  return new Blob(
    [
      `${JSON.stringify({ kind: KIND, version: 1, name, template, changes }, null, 2)}\n`,
    ],
    { type: "application/json" },
  );
}

export interface ReadDesign {
  design: SavedDesign;
  /** Typefaces it names that are not on this device. */
  missing: string[];
}

export function readDesignFile(text: string, own: readonly Face[]): ReadDesign {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  if (!raw || (raw as { kind?: unknown }).kind !== KIND)
    throw new Error("This file is not a Twyne design.");
  const layer = cleanLayer(raw);
  return {
    design: {
      ...layer,
      id: crypto.randomUUID(),
      name: layer.name ?? "Untitled design",
      savedAt: Date.now(),
    },
    missing: Object.entries(layer.changes)
      .filter(
        ([path, value]) =>
          /^type\.(text|display|label|mono|furniture)$/.test(path) &&
          !isKnownFace(String(value), own),
      )
      .map(([, value]) => String(value)),
  };
}
