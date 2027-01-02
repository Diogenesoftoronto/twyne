/**
 * A typeface with only the letters one document uses, to travel inside it.
 *
 * The outlines of the other letters are emptied; every letter keeps its
 * number, so kerning, ligatures and small capitals go on working. The empty
 * places pack to nothing. Fonts are put inside a document, never handed out.
 */
import { zlibSync } from "fflate";
import { readCharacterMap } from "./font-file";

type Tables = Map<string, Uint8Array>;

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function readTables(bytes: Uint8Array): Tables {
  const view = viewOf(bytes);
  const tables: Tables = new Map();
  for (let index = 0; index < view.getUint16(4); index++) {
    const at = 12 + index * 16;
    const start = view.getUint32(at + 8);
    tables.set(
      String.fromCharCode(...bytes.subarray(at, at + 4)),
      bytes.slice(start, start + view.getUint32(at + 12)),
    );
  }
  return tables;
}

/** Every letter the font may put in place of one already there. */
function withStandIns(gsub: Uint8Array, letters: Set<number>): void {
  const view = viewOf(gsub);
  const u16 = (at: number) => view.getUint16(at);
  const list = u16(8);
  /** Each covered glyph with its place in the coverage table. */
  const covered = (at: number): [glyph: number, place: number][] => {
    const found: [number, number][] = [];
    if (u16(at) === 1) {
      for (let i = 0; i < u16(at + 2); i++)
        found.push([u16(at + 4 + i * 2), i]);
      return found;
    }
    for (let i = 0; i < u16(at + 2); i++) {
      const range = at + 4 + i * 6;
      const first = u16(range);
      for (let glyph = first; glyph <= u16(range + 2); glyph++)
        found.push([glyph, u16(range + 4) + glyph - first]);
    }
    return found;
  };
  /** What a rule makes, and what it needs for it. */
  const rules: { from: number[]; to: number[] }[] = [];
  const read = (type: number, at: number): void => {
    if (type === 7) {
      read(u16(at + 2), at + view.getUint32(at + 4));
      return;
    }
    if (![1, 2, 3, 4, 8].includes(type)) return;
    for (const [glyph, place] of covered(at + u16(at + 2))) {
      if (type === 1)
        rules.push({
          from: [glyph],
          to: [
            u16(at) === 1
              ? (glyph + view.getInt16(at + 4)) & 0xffff
              : u16(at + 6 + place * 2),
          ],
        });
      else if (type === 8) {
        let end = at + 6 + u16(at + 4) * 2;
        end += 2 + u16(end) * 2;
        rules.push({ from: [glyph], to: [u16(end + 2 + place * 2)] });
      } else {
        const set = at + u16(at + 6 + place * 2);
        const many = Array.from({ length: u16(set) }, (_, i) => i);
        if (type !== 4)
          rules.push({
            from: [glyph],
            to: many.map((i) => u16(set + 2 + i * 2)),
          });
        else
          for (const i of many) {
            const ligature = set + u16(set + 2 + i * 2);
            rules.push({
              from: [
                glyph,
                ...Array.from({ length: u16(ligature + 2) - 1 }, (_, j) =>
                  u16(ligature + 4 + j * 2),
                ),
              ],
              to: [u16(ligature)],
            });
          }
      }
    }
  };
  for (let i = 0; i < u16(list); i++) {
    const lookup = list + u16(list + 2 + i * 2);
    for (let j = 0; j < u16(lookup + 4); j++)
      read(u16(lookup), lookup + u16(lookup + 6 + j * 2));
  }
  for (let size = -1; size !== letters.size; ) {
    size = letters.size;
    for (const { from, to } of rules)
      if (from.every((glyph) => letters.has(glyph)))
        to.forEach((glyph) => letters.add(glyph));
  }
}

/** TrueType outlines: keep the used ones and the parts they are made of. */
function lightenOutlines(tables: Tables, letters: Set<number>): void {
  const outlines = tables.get("glyf")!;
  const view = viewOf(outlines);
  const places = viewOf(tables.get("loca")!);
  const head = tables.get("head")!;
  const long = viewOf(head).getInt16(50) === 1;
  const count = places.byteLength / (long ? 4 : 2) - 1;
  const at = (glyph: number) =>
    long ? places.getUint32(glyph * 4) : places.getUint16(glyph * 2) * 2;
  for (const glyph of letters) {
    // A set hands out what is added while it is read.
    const start = at(glyph);
    if (glyph >= count || at(glyph + 1) === start) continue;
    if (view.getInt16(start) >= 0) continue;
    for (let part = start + 10; ; ) {
      const flags = view.getUint16(part);
      letters.add(view.getUint16(part + 2));
      part += 4 + (flags & 1 ? 4 : 2);
      part += flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0;
      if (!(flags & 0x20)) break;
    }
  }
  const loca = new Uint8Array((count + 1) * 4);
  const next = viewOf(loca);
  const kept: Uint8Array[] = [];
  let length = 0;
  for (let glyph = 0; glyph < count; glyph++) {
    next.setUint32(glyph * 4, length);
    if (!letters.has(glyph)) continue;
    const outline = outlines.subarray(at(glyph), at(glyph + 1));
    kept.push(outline);
    length += outline.length;
  }
  next.setUint32(count * 4, length);
  const glyf = new Uint8Array(length);
  let place = 0;
  for (const outline of kept) {
    glyf.set(outline, place);
    place += outline.length;
  }
  tables.set("glyf", glyf).set("loca", loca);
  viewOf(head).setInt16(50, 1);
}

/** PostScript outlines: say "end" in every place an unused one stood. */
function lightenPrograms(cff: Uint8Array, letters: Set<number>): void {
  const END = 14;
  const view = viewOf(cff);
  /** Where each entry of an index starts, and where the last one ends. */
  const index = (at: number): number[] => {
    const count = view.getUint16(at);
    if (!count) return [at + 2];
    const size = cff[at + 2];
    const base = at + 2 + (count + 1) * size;
    return Array.from({ length: count + 1 }, (_, i) => {
      let offset = 0;
      for (let byte = 0; byte < size; byte++)
        offset = offset * 256 + cff[at + 3 + i * size + byte];
      return base + offset;
    });
  };
  const names = index(cff[2]);
  const [start, end] = index(names.at(-1)!);
  let programs = 0;
  let last = 0;
  for (let at = start; at < end; ) {
    const byte = cff[at];
    if (byte <= 21) {
      if (byte === 17) programs = last;
      at += byte === 12 ? 2 : 1;
    } else if (byte === 28) {
      last = view.getInt16(at + 1);
      at += 3;
    } else if (byte === 29) {
      last = view.getInt32(at + 1);
      at += 5;
    } else if (byte === 30) {
      do at++;
      while ((cff[at] & 15) !== 15 && cff[at] >> 4 !== 15);
      at++;
    } else if (byte < 247) {
      last = byte - 139;
      at++;
    } else {
      last =
        byte < 251
          ? (byte - 247) * 256 + cff[at + 1] + 108
          : -(byte - 251) * 256 - cff[at + 1] - 108;
      at += 2;
    }
  }
  if (!programs) return;
  const places = index(programs);
  for (let glyph = 0; glyph < places.length - 1; glyph++)
    if (!letters.has(glyph)) cff.fill(END, places[glyph], places[glyph + 1]);
}

const padded = (length: number) => (length + 3) & ~3;

function checksum(bytes: Uint8Array): number {
  let sum = 0;
  for (let at = 0; at < bytes.length; at += 4)
    sum =
      (sum +
        ((bytes[at] << 24) |
          ((bytes[at + 1] ?? 0) << 16) |
          ((bytes[at + 2] ?? 0) << 8) |
          (bytes[at + 3] ?? 0))) >>>
      0;
  return sum;
}

function write(tables: Tables, kind: Uint8Array): Uint8Array {
  const names = [...tables.keys()].sort();
  const power = Math.floor(Math.log2(names.length));
  let at = 12 + names.length * 16;
  const out = new Uint8Array(
    at + names.reduce((sum, name) => sum + padded(tables.get(name)!.length), 0),
  );
  const view = viewOf(out);
  out.set(kind);
  view.setUint16(4, names.length);
  view.setUint16(6, 2 ** power * 16);
  view.setUint16(8, power);
  view.setUint16(10, (names.length - 2 ** power) * 16);
  const head = tables.get("head")!;
  viewOf(head).setUint32(8, 0);
  names.forEach((name, i) => {
    const table = tables.get(name)!;
    const entry = 12 + i * 16;
    for (let j = 0; j < 4; j++) out[entry + j] = name.charCodeAt(j);
    view.setUint32(entry + 4, checksum(table));
    view.setUint32(entry + 8, at);
    view.setUint32(entry + 12, table.length);
    out.set(table, at);
    if (name === "head") names[i] = name;
    at += padded(table.length);
  });
  const place = 12 + names.indexOf("head") * 16;
  view.setUint32(
    view.getUint32(place + 8) + 8,
    (0xb1b0afba - checksum(out)) >>> 0,
  );
  return out;
}

/** The font with outlines for `letters` only, and whatever they turn into. */
export function lightenFont(
  bytes: Uint8Array,
  letters: Iterable<number>,
): Uint8Array {
  const tables = readTables(bytes);
  const map = readCharacterMap(viewOf(tables.get("cmap")!), 0);
  const used = new Set([0]);
  for (const letter of letters) used.add(map(letter));
  const gsub = tables.get("GSUB");
  if (gsub) withStandIns(gsub, used);
  if (tables.has("glyf")) lightenOutlines(tables, used);
  const cff = tables.get("CFF ");
  if (cff) lightenPrograms(cff, used);
  // A signature over the old outlines says nothing about these.
  tables.delete("DSIG");
  return write(tables, bytes.subarray(0, 4));
}

/** The same font packed the way browsers read it. */
export function packFont(font: Uint8Array): Uint8Array {
  const view = viewOf(font);
  const count = view.getUint16(4);
  const entries = Array.from({ length: count }, (_, i) => {
    const at = 12 + i * 16;
    const start = view.getUint32(at + 8);
    const plain = font.subarray(start, start + view.getUint32(at + 12));
    const packed = zlibSync(plain, { level: 9 });
    return { at, plain, data: packed.length < plain.length ? packed : plain };
  });
  let place = 44 + count * 20;
  const out = new Uint8Array(
    place + entries.reduce((sum, { data }) => sum + padded(data.length), 0),
  );
  const to = viewOf(out);
  out.set([0x77, 0x4f, 0x46, 0x46]);
  out.set(font.subarray(0, 4), 4);
  to.setUint32(8, out.length);
  to.setUint16(12, count);
  to.setUint32(16, font.length);
  to.setUint16(20, 1);
  entries.forEach(({ at, plain, data }, i) => {
    const entry = 44 + i * 20;
    out.set(font.subarray(at, at + 4), entry);
    to.setUint32(entry + 4, place);
    to.setUint32(entry + 8, data.length);
    to.setUint32(entry + 12, plain.length);
    to.setUint32(entry + 16, view.getUint32(at + 4));
    out.set(data, place);
    place += padded(data.length);
  });
  return out;
}
