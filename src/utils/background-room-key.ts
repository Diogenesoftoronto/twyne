/** Meta key recording what the background room last read for a folio. */
export const roomReadKey = (folioId: string) =>
  `background-room-read:${folioId}`;
