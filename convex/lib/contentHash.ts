/**
 * A stable fingerprint of a manuscript, shared by the browser and the server.
 *
 * Sync decides "did this folio change?" by content, never by wall clocks: two
 * devices' clocks disagree, and a push time says nothing about when the words
 * were written. Both sides hash the same fields the same way so a push that
 * carries unchanged text is recognised as a no-op.
 *
 * This is a change detector, not a security primitive. Two independent 53-bit
 * lanes (cyrb53 with different seeds) plus the length keep accidental
 * collisions out of reach for manuscripts.
 */

export interface HashableManuscript {
  html: string;
  typstSource?: string | null;
  kit?: string | null;
}

function cyrb53(input: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function manuscriptHash(content: HashableManuscript): string {
  const canonical = JSON.stringify([
    content.html ?? "",
    content.typstSource ?? null,
    content.kit ?? null,
  ]);
  return [
    canonical.length.toString(36),
    cyrb53(canonical, 0x5eed).toString(36),
    cyrb53(canonical, 0x7a11).toString(36),
  ].join("-");
}
