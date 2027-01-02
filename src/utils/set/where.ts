/** Where a scene says it happens: something to call a new plan before anybody has named it. */

const ROOMS =
  "kitchen parlour parlor office bedroom bathroom nursery hall hallway corridor landing cellar basement attic loft study library bar pub tavern inn shop store bakery church chapel vestry barn stable stables garage cabin hut cottage house flat apartment studio workshop surgery ward cell classroom schoolroom café cafe restaurant canteen lobby foyer boathouse greenhouse shed tent carriage compartment galley lounge sitting-room dining-room bedsit gallery theatre theater ballroom courtroom laboratory lab morgue bank room".split(
    " ",
  );
const GROUNDS =
  "street road lane alley yard courtyard garden field meadow wood woods forest clearing beach shore quay pier jetty dock docks harbour harbor square park bridge churchyard graveyard cemetery market path hill hillside hilltop riverbank orchard deck roof rooftop camp crossroads car-park playground cliff cliffs dunes marsh moor".split(
    " ",
  );
const outside = new Set(GROUNDS);
const JOINING = new Set(
  "of and or to in on at with was were is are had has from by for as into onto over that which who when where but than then so if out up down off behind beside before after near against along across through towards toward around about like without between beyond past back whole other same next far only".split(
    " ",
  ),
);
const NOUNS = [...ROOMS, ...GROUNDS]
  .sort((a, b) => b.length - a.length)
  .join("|");
const PHRASE = new RegExp(
  `(?:(?<![\\p{L}’'-])(?:the|an?|his|her|their|my|our)\\s+|^\\s*)((?:\\p{L}[\\p{L}’'-]*\\s+){0,2}?(${NOUNS}))(?![\\p{L}’'-])`,
  "giu",
);

export interface Whereabouts {
  name: string;
  shape: "room" | "ground";
}

/** The place its heading names, or else the one its sentences speak of most. */
export function whereabouts(
  texts: readonly string[],
  heading = "",
): Whereabouts | null {
  const found = new Map<string, { name: string; worth: number }>();
  const look = (text: string, worth: number) => {
    for (const [, name, noun] of text.matchAll(PHRASE)) {
      const words = name.toLocaleLowerCase().split(/\s+/);
      if (words.some((word) => JOINING.has(word))) continue;
      const head = noun.toLocaleLowerCase();
      const known = found.get(head);
      // "the office" later in the page is still the ferry office.
      if (known) known.worth += worth;
      if (!known || (known.name.length < name.length && worth < 9))
        found.set(head, { name, worth: known?.worth ?? worth });
    }
  };
  look(heading, 9);
  texts.forEach((text, n) => look(text, n < 3 ? 1.5 : 1));
  const best = [...found.entries()].sort((p, q) => q[1].worth - p[1].worth)[0];
  return best
    ? { name: best[1].name, shape: outside.has(best[0]) ? "ground" : "room" }
    : null;
}

/** Metres, along and across, that such a room usually has. */
const SIZES: Record<string, [number, number]> = {
  kitchen: [4.6, 4],
  parlour: [5, 4.4],
  parlor: [5, 4.4],
  bedroom: [4.4, 3.8],
  bathroom: [2.6, 2.2],
  nursery: [4.2, 3.6],
  hall: [7, 4.2],
  hallway: [6.5, 1.8],
  corridor: [9, 1.8],
  landing: [3.4, 2.2],
  cellar: [6, 4.6],
  basement: [6.4, 5],
  attic: [7, 4.4],
  loft: [7, 5],
  study: [4.4, 3.8],
  library: [8, 6],
  bar: [8, 6],
  pub: [9, 6.4],
  tavern: [9, 6.4],
  inn: [9, 6.4],
  shop: [6, 5],
  store: [7, 5.4],
  bakery: [6, 5],
  church: [20, 9],
  chapel: [11, 6],
  vestry: [4, 3.4],
  barn: [13, 8],
  stable: [9, 5],
  stables: [12, 5],
  garage: [6, 3.4],
  hut: [4, 3.2],
  cottage: [6, 5],
  studio: [7, 6],
  workshop: [7, 5],
  ward: [14, 6.4],
  cell: [3.2, 2.4],
  classroom: [8, 7],
  schoolroom: [8, 7],
  café: [8, 6],
  cafe: [8, 6],
  restaurant: [10, 7],
  canteen: [12, 8],
  lobby: [8, 6],
  foyer: [8, 6],
  boathouse: [8, 5],
  greenhouse: [6, 3],
  shed: [3, 2.4],
  tent: [3.4, 2.8],
  carriage: [12, 2.8],
  compartment: [2.2, 2],
  galley: [3.4, 2.2],
  lounge: [6, 5],
  gallery: [14, 6],
  theatre: [22, 16],
  theater: [22, 16],
  ballroom: [18, 12],
  courtroom: [12, 9],
  laboratory: [8, 6],
  lab: [8, 6],
  morgue: [7, 5],
  bank: [9, 7],
};

export function roomSize(name: string): { x: number; y: number } {
  const noun = name.toLocaleLowerCase().split(/\s+/).pop() ?? "";
  const [x, y] = SIZES[noun] ?? [5.4, 4.2];
  return { x, y };
}
