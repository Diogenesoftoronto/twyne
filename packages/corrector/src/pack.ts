/** The word pack: `TWCR`, a version, a count, then a name, a start and a size
 * for each section. The rest is for the engine to know. */
const MAGIC = 0x52435754;
const HEAD = 12;

/** How long the whole pack is. 0 while its head has not all arrived. */
export function packSize(head: Uint8Array): number {
  if (head.length < HEAD) return 0;
  const view = new DataView(head.buffer, head.byteOffset, head.length);
  if (view.getUint32(0, true) !== MAGIC)
    throw new Error("This is not a word pack.");
  const count = view.getUint32(8, true);
  const end = HEAD + count * HEAD;
  if (head.length < end) return 0;
  let size = end;
  for (let at = HEAD; at < end; at += HEAD)
    size = Math.max(
      size,
      view.getUint32(at + 4, true) + view.getUint32(at + 8, true),
    );
  // Every section starts on a multiple of four, and so would the next one.
  return Math.ceil(size / 4) * 4;
}
