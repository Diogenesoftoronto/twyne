/** Typefaces a House adds from its own files. They stay on this device. */
import type { FaceKind, OwnFace } from "./faces";
import { readFontFile, type FontFile } from "./font-file";

export interface FontUpload {
  name: string;
  bytes: Uint8Array;
}

/** What storage keeps: the files as they came, and nothing worked out. */
export interface KeptFace {
  id: string;
  files: FontUpload[];
  addedAt: number;
}

const FALLBACK: Record<FaceKind, string> = {
  serif: 'Georgia, "Times New Roman", serif',
  sans: "system-ui, sans-serif",
  mono: "ui-monospace, Consolas, monospace",
  typewriter: '"Courier New", monospace',
  display: "Georgia, serif",
};

const kindOf = (font: FontFile): FaceKind =>
  font.monospaced
    ? "mono"
    : /sans|grotes|gothic/i.test(font.family)
      ? "sans"
      : "serif";

export function ownFace(kept: KeptFace): OwnFace | null {
  const read = kept.files.flatMap(({ name, bytes }) => {
    try {
      return [{ name, bytes, font: readFontFile(bytes) }];
    } catch {
      return [];
    }
  });
  if (!read.length) return null;
  const plain =
    read.find(({ font }) => !font.italic && font.weight === 400) ?? read[0];
  const { font } = plain;
  const kind = kindOf(font);
  // The path carries the file's identity: the typesetter keeps what it was sent.
  const path = (name: string, bytes: Uint8Array) =>
    `${kept.id}/${bytes.length}-${name}`;
  return {
    own: true,
    id: kept.id,
    label: font.family,
    family: font.family,
    typst: { family: font.typstFamily, stretch: font.stretch },
    kind,
    note: "Added by the House. Kept on this device.",
    files: read.map(({ name, bytes, font: { weight, italic } }) => ({
      file: path(name, bytes),
      weight,
      italic,
    })),
    cap: font.capHeight,
    width: font.averageWidth,
    smallCaps: font.smallCaps,
    fallback: FALLBACK[kind],
    data: Object.fromEntries(
      read.map(({ name, bytes }) => [path(name, bytes), bytes]),
    ),
  };
}

/** Sort uploads into families, and say plainly which files cannot be used. */
export function sortUploads(uploads: readonly FontUpload[]): {
  faces: KeptFace[];
  refused: string[];
} {
  const refused: string[] = [];
  const families = new Map<string, FontUpload[]>();
  for (const upload of uploads) {
    try {
      const font = readFontFile(upload.bytes);
      if (font.embedding === "forbidden") {
        refused.push(
          `${upload.name}: its licence does not allow it inside a PDF.`,
        );
        continue;
      }
      if (font.variable) {
        refused.push(
          `${upload.name}: a variable font prints in one weight only. Add the separate files for each weight.`,
        );
        continue;
      }
      families.set(font.family, [...(families.get(font.family) ?? []), upload]);
    } catch (error) {
      refused.push(
        `${upload.name}: ${error instanceof Error ? error.message : "it could not be read."}`,
      );
    }
  }
  return {
    faces: [...families].map(([family, files]) => ({
      id: `own-${family
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 60)}`,
      files,
      addedAt: Date.now(),
    })),
    refused,
  };
}
