/**
 * Read what the composing room needs to know about a font from the file itself:
 * its name, weight and measurements, which characters it can print, and whether
 * its maker allows it to be embedded in a document.
 *
 * TrueType and OpenType share one container, so this reads both. WOFF files are
 * compressed and the typesetter cannot use them.
 */
export interface FontFile {
  /** Family as a stylesheet names it: "Barlow Condensed". */
  family: string;
  /** Family with weight and width words removed, as Typst files it: "Barlow". */
  typstFamily: string;
  style: string;
  weight: number;
  italic: boolean;
  /** Percent of normal width, 100 for most faces. */
  stretch: number;
  /** Height of a capital as a share of the type size. */
  capHeight: number;
  xHeight: number;
  /** Average width of running lower-case text as a share of the type size. */
  averageWidth: number;
  monospaced: boolean;
  smallCaps: boolean;
  oldStyleFigures: boolean;
  /** A variable font prints only its default instance. */
  variable: boolean;
  /** What the font's own licence bits say about putting it in a document. */
  embedding: "allowed" | "preview" | "forbidden";
  covers(codePoint: number): boolean;
}

const WIDTHS = [50, 62.5, 75, 87.5, 100, 112.5, 125, 150, 200];

/** English letter frequencies, for a measure that means "characters per line". */
const FREQUENCY: Record<string, number> = {
  " ": 180,
  e: 102,
  t: 75,
  a: 65,
  o: 62,
  n: 57,
  i: 57,
  s: 53,
  r: 50,
  h: 50,
  l: 33,
  d: 33,
  u: 23,
  c: 22,
  m: 20,
  f: 20,
  w: 17,
  g: 16,
  p: 15,
  y: 14,
  b: 13,
  v: 8,
  k: 5,
};

/** Words Typst drops from a family name before it files the font. */
const STYLE_WORDS =
  /[\s_-]+(?:(?:extra|ext|ex|x|semi|sem|sm|demi|dem|ultra)[\s_-]*)?(?:normal|italic|oblique|slanted|thin|th|hairline|light|lt|regular|medium|med|md|bold|bd|demi|extb|black|blk|bk|heavy|narrow|condensed|cond|cn|cd|compressed|expanded|exp)$/i;

function trimmedFamily(family: string): string {
  let name = family.replace(/\s*(?:var|vf|variable)$/i, "").trim();
  for (;;) {
    const shorter = name.replace(STYLE_WORDS, "").trim();
    if (!shorter || shorter === name) return name;
    name = shorter;
  }
}

export function readFontFile(bytes: Uint8Array): FontFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) =>
    String.fromCharCode(...bytes.subarray(at, at + 4));
  const kind = bytes.length > 12 ? tag(0) : "";
  if (kind === "wOFF" || kind === "wOF2")
    throw new Error(
      "This is a web font. The typesetter needs the .ttf or .otf file.",
    );
  if (kind === "ttcf")
    throw new Error(
      "This is a collection of fonts. Add the single .ttf or .otf files.",
    );
  if (kind !== "OTTO" && kind !== "true" && kind !== "\u0000\u0001\u0000\u0000")
    throw new Error("This file is not a .ttf or .otf font.");
  const tables = new Map<string, { at: number; length: number }>();
  const count = view.getUint16(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    if (at + 16 > bytes.length) break;
    tables.set(tag(at), {
      at: view.getUint32(at + 8),
      length: view.getUint32(at + 12),
    });
  }
  const table = (name: string) => {
    const found = tables.get(name);
    if (!found || found.at + found.length > bytes.length) return null;
    return found;
  };
  const head = table("head");
  const cmap = table("cmap");
  const hhea = table("hhea");
  const hmtx = table("hmtx");
  if (!head || !cmap || !hhea || !hmtx || !table("name"))
    throw new Error("This font file is damaged or incomplete.");
  const em = view.getUint16(head.at + 18) || 1000;
  const names = readNames(view, bytes, table("name")!);
  const os2 = table("OS/2");
  const style = names.get(17) ?? names.get(2) ?? "Regular";
  const selection = os2 ? view.getUint16(os2.at + 62) : 0;
  const italic =
    (selection & 1) !== 0 ||
    (selection & 512) !== 0 ||
    (view.getUint16(head.at + 44) & 2) !== 0 ||
    // Some faces forget the bits and only say so in their name.
    /italic|oblique|slanted/i.test(style);
  const version = os2 ? view.getUint16(os2.at) : 0;
  const fsType = os2 ? view.getUint16(os2.at + 8) : 0;
  const map = readCharacterMap(view, cmap.at);
  const metrics = view.getUint16(hhea.at + 34);
  const advance = (glyph: number) =>
    view.getUint16(hmtx.at + Math.min(glyph, Math.max(0, metrics - 1)) * 4) /
    em;
  let total = 0;
  let share = 0;
  for (const [letter, weight] of Object.entries(FREQUENCY)) {
    const glyph = map(letter.codePointAt(0)!);
    if (!glyph) continue;
    total += advance(glyph) * weight;
    share += weight;
  }
  const features = readFeatures(view, table("GSUB"));
  // It goes into stylesheets and Word files, so only a name may come through.
  const family =
    (names.get(16) ?? names.get(1) ?? "")
      .replace(/["\\<>&{};\p{Cc}]/gu, "")
      .trim() || "Untitled face";
  const capHeight = os2 && version >= 2 ? view.getInt16(os2.at + 88) / em : 0;
  return {
    family,
    typstFamily: trimmedFamily(names.get(1) ?? family),
    style,
    weight: os2 ? view.getUint16(os2.at + 4) || 400 : 400,
    italic,
    stretch: os2 ? (WIDTHS[view.getUint16(os2.at + 6) - 1] ?? 100) : 100,
    // Typst falls back to the ascender when a font does not state its capitals.
    capHeight:
      capHeight > 0
        ? capHeight
        : view.getInt16(os2 ? os2.at + 68 : hhea.at + 4) / em,
    xHeight: os2 && version >= 2 ? view.getInt16(os2.at + 86) / em || 0.5 : 0.5,
    averageWidth: share ? total / share : 0.5,
    monospaced: ["i", "m", "W", "."].every(
      (letter, _, all) =>
        advance(map(letter.codePointAt(0)!)) ===
        advance(map(all[0].codePointAt(0)!)),
    ),
    smallCaps: features.has("smcp"),
    oldStyleFigures: features.has("onum"),
    variable: tables.has("fvar"),
    // Bit 1 forbids embedding outright; bit 2 allows preview and print only.
    embedding: fsType & 2 ? "forbidden" : fsType & 4 ? "preview" : "allowed",
    covers: (codePoint) => map(codePoint) !== 0,
  };
}

function readNames(
  view: DataView,
  bytes: Uint8Array,
  table: { at: number; length: number },
): Map<number, string> {
  const names = new Map<number, string>();
  const count = view.getUint16(table.at + 2);
  const strings = table.at + view.getUint16(table.at + 4);
  for (let i = 0; i < count; i++) {
    const at = table.at + 6 + i * 12;
    const platform = view.getUint16(at);
    const language = view.getUint16(at + 4);
    const id = view.getUint16(at + 6);
    if (![1, 2, 16, 17].includes(id)) continue;
    const start = strings + view.getUint16(at + 10);
    const raw = bytes.subarray(start, start + view.getUint16(at + 8));
    const english = platform === 3 && language === 0x409;
    if (names.has(id) && !english) continue;
    let text = "";
    if (platform === 1) text = String.fromCharCode(...raw);
    else
      for (let j = 0; j + 1 < raw.length; j += 2)
        text += String.fromCharCode((raw[j] << 8) | raw[j + 1]);
    if (text.trim()) names.set(id, text.trim());
  }
  return names;
}

/** Glyph lookup from the widest Unicode table the font carries. */
export function readCharacterMap(
  view: DataView,
  at: number,
): (codePoint: number) => number {
  const candidates: { offset: number; rank: number; format: number }[] = [];
  const count = view.getUint16(at + 2);
  for (let i = 0; i < count; i++) {
    const platform = view.getUint16(at + 4 + i * 8);
    const encoding = view.getUint16(at + 6 + i * 8);
    const offset = at + view.getUint32(at + 8 + i * 8);
    const format = view.getUint16(offset);
    if (format !== 4 && format !== 12) continue;
    if (platform !== 0 && platform !== 3) continue;
    if (platform === 3 && encoding !== 1 && encoding !== 10) continue;
    candidates.push({ offset, format, rank: format === 12 ? 2 : 1 });
  }
  const best = candidates.sort((a, b) => b.rank - a.rank)[0];
  if (!best) return () => 0;
  const { offset, format } = best;
  if (format === 12) {
    const groups = view.getUint32(offset + 12);
    return (codePoint) => {
      let low = 0;
      let high = groups - 1;
      while (low <= high) {
        const middle = (low + high) >> 1;
        const group = offset + 16 + middle * 12;
        const start = view.getUint32(group);
        if (codePoint < start) high = middle - 1;
        else if (codePoint > view.getUint32(group + 4)) low = middle + 1;
        else return view.getUint32(group + 8) + codePoint - start;
      }
      return 0;
    };
  }
  const segments = view.getUint16(offset + 6) / 2;
  const ends = offset + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const ranges = deltas + segments * 2;
  return (codePoint) => {
    if (codePoint > 0xffff) return 0;
    for (let i = 0; i < segments; i++) {
      if (codePoint > view.getUint16(ends + i * 2)) continue;
      const start = view.getUint16(starts + i * 2);
      if (codePoint < start) return 0;
      const delta = view.getUint16(deltas + i * 2);
      const range = view.getUint16(ranges + i * 2);
      if (!range) return (codePoint + delta) & 0xffff;
      const glyph = view.getUint16(
        ranges + i * 2 + range + (codePoint - start) * 2,
      );
      return glyph ? (glyph + delta) & 0xffff : 0;
    }
    return 0;
  };
}

function readFeatures(
  view: DataView,
  table: { at: number; length: number } | null,
): Set<string> {
  const features = new Set<string>();
  if (!table || table.length < 10) return features;
  const list = table.at + view.getUint16(table.at + 6);
  const count = view.getUint16(list);
  for (let i = 0; i < count; i++) {
    const at = list + 2 + i * 6;
    if (at + 4 > table.at + table.length) break;
    features.add(
      String.fromCharCode(
        view.getUint8(at),
        view.getUint8(at + 1),
        view.getUint8(at + 2),
        view.getUint8(at + 3),
      ),
    );
  }
  return features;
}
