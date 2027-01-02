/**
 * The set's depth as a picture a painting model can follow: near is light, far
 * is dark, and black is where there is nothing at all. The steps are
 * logarithmic, so a hand's breadth at arm's length counts for as much as a
 * metre across the street.
 */
import { zlibSync } from "fflate";

export interface LogDepth {
  png: Uint8Array;
  zMin: number;
  zMax: number;
}

const FURTHEST = 60;
const WHITE = 65_535;

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function chunk(name: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = name.charCodeAt(i);
  out.set(body, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < out.length - 4; i++)
    crc = TABLE[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  view.setUint32(out.length - 4, (crc ^ 0xffffffff) >>> 0);
  return out;
}

export function greyPng(
  width: number,
  height: number,
  grey: Uint16Array,
): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([16, 0, 0, 0, 0], 8);
  const stride = width * 2;
  const rows = new Uint8Array((stride + 1) * height);
  for (let v = 0; v < height; v++) {
    const start = v * (stride + 1);
    // Each row as its difference from the one above: depth is mostly smooth.
    rows[start] = 2;
    for (let u = 0; u < width; u++) {
      const value = grey[v * width + u];
      const above = v ? grey[(v - 1) * width + u] : 0;
      rows[start + 1 + u * 2] = ((value >> 8) - (above >> 8)) & 255;
      rows[start + 2 + u * 2] = ((value & 255) - (above & 255)) & 255;
    }
  }
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlibSync(rows, { level: 1 })),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Null when there is nothing in front of the camera. */
export function logDepth(raster: {
  width: number;
  height: number;
  depth: Float32Array;
}): LogDepth | null {
  let [zMin, zMax] = [Infinity, 0];
  for (const z of raster.depth) {
    if (!z || z > FURTHEST) continue;
    if (z < zMin) zMin = z;
    if (z > zMax) zMax = z;
  }
  if (zMax <= 0) return null;
  zMin = Math.floor(zMin * 0.99 * 1000) / 1000;
  zMax = Math.max(zMin + 0.1, Math.ceil(zMax * 1.01 * 1000) / 1000);
  const span = Math.log(zMax / zMin);
  const grey = new Uint16Array(raster.depth.length);
  raster.depth.forEach((z, i) => {
    if (z && z <= FURTHEST)
      grey[i] = Math.max(
        1,
        Math.min(WHITE, Math.round(WHITE * (1 - Math.log(z / zMin) / span))),
      );
  });
  return { png: greyPng(raster.width, raster.height, grey), zMin, zMax };
}
