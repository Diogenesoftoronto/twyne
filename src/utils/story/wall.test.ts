import { describe, expect, test } from "bun:test";
import { besideScene, sceneAt } from "./beside";
import { lowCauseway } from "./fixtures/low-causeway";
import { buildStory } from "./model";
import { queriesOf } from "./queries";
import { clockScale } from "./scale";
import { suspicionOf } from "./suspicion";
import { chapterFromHtml } from "./text";
import {
  besidePoint,
  carriedIn,
  cascade,
  clockPeople,
  knowRows,
  lawRows,
  nameRows,
  reachOf,
  setFlags,
  stepsOf,
  strandLayout,
  tagSpot,
  threadRows,
} from "./wall";
import { placementsOf } from "./whereabouts";

const example = lowCauseway();
const story = buildStory({
  file: example.file,
  names: example.names,
  chapters: example.chapters.map((c) =>
    chapterFromHtml(c.folio, c.title, c.html),
  ),
});
const queries = queriesOf(story);

describe("the lenses", () => {
  test("threads: what is loose comes first, and says which end", () => {
    const { rows, untold } = threadRows(story, queries);
    const loose = Object.fromEntries(rows.map((r) => [r.item.id, r.loose]));
    expect(
      rows
        .slice(0, 4)
        .map((r) => r.item.id)
        .sort(),
    ).toEqual(["button", "key", "page", "unanswered"]);
    expect(loose.key).toBe("start");
    expect(loose.button).toBe("end");
    expect(loose["ten-minutes"]).toBeUndefined();
    expect(rows.find((r) => r.item.id === "button")!.to).toBe(story.words);
    // A thing plainly shown and done is no thread.
    expect(rows.map((r) => r.item.id)).not.toContain("finds");
    expect(untold).toEqual([]);
  });

  test("who knows: each hold in the order of the telling, the reader's too", () => {
    const rows = knowRows(story, queries);
    const will = rows.find((r) => r.item.id === "will")!;
    const says = will.marks.map((m) => [m.person ?? "reader", m.by]);
    expect(says).toContainEqual(["ruth", "acts"]);
    expect(says).toContainEqual(["ruth", "told"]);
    expect(will.marks.find((m) => m.by === "acts")!.early).toBe(true);
    expect(rows[0].item.id).toBe("will");
    const murder = rows.find((r) => r.item.id === "murder")!;
    // Ines has known since that night, long before the reader is told.
    const ines = murder.marks.find((m) => m.person === "ines")!;
    const reader = murder.marks.find((m) => m.person === null)!;
    expect(ines.by).toBe("did");
    expect(ines.at).toBeGreaterThan(0);
    expect(ines.at).toBeLessThan(reader.at);
    expect(knowRows(story, queries, "tom").length).toBeLessThan(rows.length);
  });

  test("suspicion: a stop where told words rule somebody out", () => {
    const question = story.file.questions.find((q) => q.id === "q-killer")!;
    const suspicion = suspicionOf(story, question);
    const ines = suspicion.tracks.find((t) => t.answer.id === "a-ines")!;
    const steps = stepsOf(ines, suspicion.end);
    expect(steps[0]).toMatchObject({ from: 0, stands: true, points: 0 });
    expect(steps[steps.length - 1].stands).toBe(false);
    expect(steps[steps.length - 1].to).toBe(suspicion.end);
  });

  test("causes: each once, under what last brought it about", () => {
    const rows = cascade(story);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expect(rows.length).toBe(story.order.length + story.undated.length);
    const murder = rows.find((r) => r.id === "murder")!;
    expect(murder.via).toBe("turns-back");
    expect(murder.also).toEqual(["threat"]);
    expect(rows.find((r) => r.id === "watch")!.depth).toBe(0);
  });

  test("laws and people bring their queries with them", () => {
    const tide = lawRows(story, queries).find((r) => r.law.id === "tide")!;
    expect(tide.queries).toHaveLength(1);
    expect(tide.uses.length).toBeGreaterThan(1);
    const rows = nameRows(story, queries);
    expect(rows[0].name.id).toBe("pell");
    expect(rows[0].facts).toHaveLength(2);
    const tom = rows.find((r) => r.name.id === "tom")!;
    expect(tom.scenes).toHaveLength(story.scenes.length);
    expect(tom.scenes).toContain(2);
    expect(tom.scenes).toContain(1);
  });

  test("whereabouts: a strand each, truth and claim apart, the break marked", () => {
    const people = clockPeople(story, queries);
    expect(people).toEqual(
      expect.arrayContaining(["ruth", "julian", "ines", "pell"]),
    );
    const placed = placementsOf(story);
    const scale = clockScale(placed, { width: 900, day1: story.file.day1 });
    const { bands, knots, links } = strandLayout(story, scale, people);
    for (const knot of knots) {
      const band = bands.find((b) => b.place === knot.placement.place)!;
      expect(knot.y).toBeGreaterThan(band.y0);
      expect(knot.y).toBeLessThan(band.y1);
    }
    // No two strands on one spot.
    const spots = knots.map((k) => `${Math.round(k.x0)} ${k.y}`);
    expect(new Set(spots).size).toBe(spots.length);
    const broken = links.filter((l) => l.meeting.holds === "no" && !l.claimed);
    // The drawing and the query speak of the same journey.
    const late = broken.find((l) => l.person === "julian")!;
    expect(late.since.place).toBe("library");
    expect(queries.find((q) => q.kind === "apart")!.why).toContain(
      `It takes ${late.meeting.road} minutes`,
    );
    expect(knots.some((k) => k.claimed && k.placement.person === "ruth")).toBe(
      true,
    );
  });
});

describe("beside the line", () => {
  const at = (chapter: number, words: string) => {
    const index = chapter - 1;
    const from = story.chapters[index].text.indexOf(words);
    const scene = sceneAt(story, story.chapters[index].folio, from)!;
    return besideScene(story, queries, scene.index)!;
  };

  test("who is there and what each of them brings", () => {
    const lamp = at(2, "She ought to have been thinking about the letters");
    expect(lamp.present.map((p) => p.id)).toEqual(["ruth", "julian"]);
    const ruth = lamp.present[0].coming;
    expect(ruth.knows.map((l) => l.item)).toContain("threat");
    expect([...ruth.knows, ...ruth.told].map((l) => l.item)).not.toContain(
      "will",
    );
  });

  test("what the scene plants, and the trouble in it", () => {
    const lamp = at(2, "She ought to have been thinking about the letters");
    expect(lamp.here.map((h) => h.item.id)).toContain("will");
    expect(lamp.queries.map((q) => q.kind)).toContain("early");
  });

  test("what the reader has not heard of for a long time", () => {
    const end = at(6, "You told us nobody crosses");
    expect(end.overdue.map((o) => o.item.id)).toContain("button");
    expect(
      end.overdue.find((o) => o.item.id === "button")!.paid,
    ).toBeUndefined();
    expect(at(1, "At the ninth post").overdue).toEqual([]);
  });
});

describe("labels over the clock", () => {
  test("stand apart, hang left at the edge, and never have a stem through them", () => {
    const marks = [
      { x: 0, wide: 100, rank: 0 },
      { x: 40, wide: 100, rank: 0 },
      { x: 80, wide: 100, rank: 1 },
      { x: 90, wide: 100, rank: 0 },
      { x: 390, wide: 100, rank: 0 },
    ];
    const flags = setFlags(marks, 3, 400);
    // The one that matters is set first, and lowest.
    expect(flags[2]).toEqual({ lane: 0, left: false });
    expect(flags[4]).toEqual({ lane: 0, left: true });
    const laid = marks.flatMap((m, i) => {
      const flag = flags[i];
      const x0 = flag?.left ? m.x - m.wide : m.x;
      return flag ? [{ x: m.x, x0, x1: x0 + m.wide, lane: flag.lane }] : [];
    });
    for (const a of laid)
      for (const b of laid) {
        if (a === b) continue;
        if (a.lane === b.lane) expect(a.x1 <= b.x0 || b.x1 <= a.x0).toBe(true);
        if (a.lane > b.lane) expect(a.x > b.x0 && a.x < b.x1).toBe(false);
      }
  });
});

describe("a few words beside a point", () => {
  const size = { wide: 90, high: 16 };
  const chip = (x: number, y: number) => ({
    x: x - 11,
    y: y - 11,
    wide: 22,
    high: 22,
  });
  const clear = (
    a: { x: number; y: number; wide: number; high: number },
    b: typeof a,
  ) =>
    a.x + a.wide <= b.x ||
    b.x + b.wide <= a.x ||
    a.y + a.high <= b.y ||
    b.y + b.high <= a.y;

  test("they stand on the right, or wherever they cover nothing", () => {
    const point = { x: 200, y: 100 };
    expect(besidePoint(point, size, [], 800)).toMatchObject({ x: 209, y: 92 });
    const taken = [chip(240, 100), chip(150, 100)];
    const spot = besidePoint(point, size, taken, 800);
    for (const box of taken) expect(clear(spot, box)).toBe(true);
  });

  test("they never run off the sheet", () => {
    const spot = besidePoint({ x: 380, y: 10 }, size, [], 400);
    expect(spot.x).toBeGreaterThanOrEqual(0);
    expect(spot.x + spot.wide).toBeLessThanOrEqual(400);
    expect(spot.y).toBeGreaterThanOrEqual(0);
  });
});

describe("marks that crowd each other", () => {
  test("each keeps its half of the way to the next, and piles stand up", () => {
    const reach = reachOf([100, 108, 200, 200], 11);
    expect(reach[0]).toEqual({ lift: 0, left: 11, right: 4 });
    expect(reach[1]).toEqual({ lift: 0, left: 4, right: 11 });
    expect(reach[2]).toEqual({ lift: 0, left: 11, right: 11 });
    expect(reach[3].lift).toBe(1);
  });
});

describe("another order", () => {
  const before = ["a", "b", "c", "d", "e"];
  test("only what was carried counts as moved", () => {
    expect([...carriedIn(before, ["b", "c", "d", "a", "e"])]).toEqual(["a"]);
    expect([...carriedIn(before, ["a", "e", "b", "c", "d"])]).toEqual(["e"]);
    expect(carriedIn(before, before).size).toBe(0);
    expect(carriedIn(before, ["e", "d", "c", "b", "a"]).size).toBe(4);
  });
});

test("a word on a line covers no mark and stays on the sheet", () => {
  expect(tagSpot([5, 200], 80, 400)).toEqual({ x: 200, side: "after" });
  expect(tagSpot([150, 390], 80, 400)).toEqual({ x: 150, side: "before" });
  // Neither end has room: the widest gap between two marks does.
  expect(tagSpot([5, 60, 240, 390], 80, 400)).toEqual({ x: 60, side: "after" });
  expect(tagSpot([5, 90, 180, 270, 360], 80, 400)).toBeNull();
});
