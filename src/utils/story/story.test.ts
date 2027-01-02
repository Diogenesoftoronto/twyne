/**
 * The questions a mystery writer asks, answered from "The Low Causeway".
 * The piece is sound except for one deliberate hole of each kind.
 */
import { describe, expect, test } from "bun:test";
import { sceneAt } from "./beside";
import { fallsWith } from "./causes";
import { lowCauseway } from "./fixtures/low-causeway";
import { longNovel } from "./fixtures/long-novel";
import { comingInto, readerAt } from "./knowledge";
import { usesOf } from "./laws";
import { buildStory, nameOf, sayScene, toldIn, type Story } from "./model";
import { queriesOf } from "./queries";
import { turnStory } from "./shelf";
import { standingAt, suspicionOf, verdictOn } from "./suspicion";
import { chapterFromHtml } from "./text";
import { filedWhen, readWhenText, sayDay } from "./time";
import { readStory, type StoryChange, type StoryFile } from "./types";
import {
  applyWhatIf,
  keepWhatIf,
  partsOf,
  tryWhatIf,
  whatIfAnswer,
  withChange,
} from "./what-if";
import { opportunityFor, placementsOf, placesAt } from "./whereabouts";

const example = lowCauseway();
const chapters = example.chapters.map((c) =>
  chapterFromHtml(c.folio, c.title, c.html),
);
const lay = (change: (file: StoryFile) => StoryFile = (file) => file): Story =>
  buildStory({ file: change(example.file), names: example.names, chapters });
const story = lay();
const sceneOf = (key: string) =>
  story.scenes.find((scene) => scene.key === key)!.index;
const openQueries = (from: Story) =>
  queriesOf(from).filter((query) => !query.meant);
const ask = (kind: string, from = story) =>
  openQueries(from).filter((query) => query.kind === kind);

test("every hole left in the piece is found, once, and nothing else is", () => {
  const found = openQueries(story).map(
    (query) => `${query.kind}: ${query.question ?? query.items.join(", ")}`,
  );
  expect(found.sort()).toEqual(
    [
      "unpaid: button",
      "unplanted: key",
      "once: unanswered",
      "close: page",
      "early: will",
      "claims: pell-says, ruth-says",
      "apart: brandy, sits",
      "ruled out: q-killer",
      "too easy: q-will",
      "no cause: watch",
      "law: tide, crosses",
      "two ways: eyes-grey, eyes-brown",
    ].sort(),
  );
});

describe("fair play", () => {
  test("each query brings the words it read", () => {
    const [once] = ask("once");
    expect(once.passages.map((p) => p.quote)).toEqual([
      "Nobody answered.",
      "Mrs Pell rang the surgery at eleven on Tuesday and nobody answered.",
    ]);
    expect(once.say).toContain("mentioned once");
    expect(ask("unplanted")[0].passages[0].quote).toBe(
      "the spare key that hangs under the third slate",
    );
  });

  test("a second mention on the way mends the distance", () => {
    const mended = lay((file) => ({
      ...file,
      items: file.items.map((item) =>
        item.id === "unanswered"
          ? {
              ...item,
              tellings: [
                ...item.tellings,
                {
                  ...item.tellings[0],
                  id: "again",
                  anchor: file.items.find((i) => i.id === "cuff")!.tellings[1]
                    .anchor,
                },
              ],
            }
          : item,
      ),
    }));
    expect(ask("once", mended)).toEqual([]);
  });

  test("a writer can say a thing is meant", () => {
    const [unpaid] = ask("unpaid");
    const answered = lay((file) => ({ ...file, meant: [unpaid.id] }));
    expect(ask("unpaid", answered)).toEqual([]);
    expect(queriesOf(answered).find((q) => q.id === unpaid.id)?.meant).toBe(
      true,
    );
  });
});

test("at the very end of a scene, one is still in it", () => {
  const [first, second] = story.scenes;
  expect(second.chapter).toBe(first.chapter);
  for (const offset of [first.from, first.to - 1, first.to, second.from - 1])
    expect(sceneAt(story, chapters[0].folio, offset)?.index).toBe(0);
  expect(sceneAt(story, chapters[0].folio, second.from)?.index).toBe(1);
  const last = story.scenes.filter((s) => s.chapter === 0).at(-1)!;
  expect(sceneAt(story, chapters[0].folio, last.to + 9)?.index).toBe(
    last.index,
  );
  // The words stay where they are, whatever order is being tried.
  const order = story.scenes.map((s) => s.key).reverse();
  const input = { file: example.file, names: example.names, chapters };
  const turned = tryWhatIf(input, story, {
    changes: [{ do: "order", scenes: order }],
  }).story;
  for (const scene of story.scenes) {
    const { folio } = story.chapters[scene.chapter];
    expect(sceneAt(turned, folio, scene.from)?.key).toBe(scene.key);
    expect(sceneAt(turned, folio, scene.to)?.key).toBe(scene.key);
  }
});

describe("who knows what, when", () => {
  test("Ruth thinks about a will she has not been told of", () => {
    const [early] = ask("early");
    expect(early.say).toBe(
      "Ruth Thorne acts on something not learnt yet: Edmund makes a new will",
    );
    expect(early.why).toContain("2. The Lamp, scene 1");
    expect(early.why).toContain("4. What Was Said, scene 2");
  });

  test("two scenes in the same vague hours settle nothing against her", () => {
    // Told later need not have happened later: it may be a step back in time.
    const vague = lay((file) => ({
      ...file,
      scenes: file.scenes.map((s) => ({
        ...s,
        when: { from: 0, to: 3 * 1440 },
      })),
      items: file.items.map((i) => (i.id === "will" ? { ...i, who: [] } : i)),
    }));
    expect(ask("early", vague)).toEqual([]);
  });

  test("what each of them brings into the last scene", () => {
    const at = sceneOf("s-told");
    const wren = comingInto(story, "wren", at);
    expect(wren.fooled.map((l) => l.item)).toEqual(["ines-says"]);
    expect(wren.told.map((l) => l.item).sort()).toEqual(
      ["pell-says", "ruth-says", "tom-says"].sort(),
    );
    const ruth = comingInto(story, "ruth", at);
    expect(ruth.told.map((l) => l.item)).toEqual(["will"]);
    expect(ruth.knows.map((l) => l.item)).toContain("sets-out");
    // She was never told that the doctor turned back, and the wall says so.
    expect([...ruth.knows, ...ruth.told].map((l) => l.item)).not.toContain(
      "turns-back",
    );
  });

  test("people learn by the clock, the reader by the page", () => {
    // Ines has known about the certificate for ten years; the reader, one page.
    expect(comingInto(story, "ines", 0).knows.map((l) => l.item)).toEqual([
      "certificate",
    ]);
    const told = story.tellings.get("certificate")!;
    expect(readerAt(story, "certificate", told[0].at - 1)).toBe("nothing");
    expect(readerAt(story, "certificate", told[0].at)).toBe("hinted");
    expect(readerAt(story, "certificate", told[1].at)).toBe("knows");
    expect(readerAt(story, "murder", story.words)).toBe("knows");
    expect(readerAt(story, "murder", story.tellings.get("murder")![0].at)).toBe(
      "nothing",
    );
  });
});

describe("whereabouts", () => {
  test("two claims that cannot both hold", () => {
    const [claims] = ask("claims");
    expect(claims.passages.map((p) => p.quote).sort()).toEqual([
      "I was alone in the kitchen from nine to eleven",
      "Mrs Pell and I were in here until half past ten",
    ]);
    expect(claims.why).toContain("Neither is filed as a lie");
  });

  test("a vague hour in a claim is one moment, not a stay", () => {
    const tomSays = (text: string, from: number, to: number) =>
      lay((file) => ({
        ...file,
        items: file.items.map((i) =>
          i.id === "tom-says" ? { ...i, when: { text, from, to } } : i,
        ),
      }));
    const spans = (from: Story) =>
      placementsOf(from)
        .filter((p) => p.id === "tom-says")
        .map((p) => p.span);
    expect(spans(tomSays("about ten", 1305, 1335))).toEqual([false]);
    expect(spans(tomSays("between nine and eleven", 1260, 1380))).toEqual([
      true,
    ]);
  });

  test("a road that is too long for the time", () => {
    const [apart] = ask("apart");
    expect(apart.why).toContain("It takes 40 minutes, and there are 15.");
    expect(apart.say).toBe("Julian Thorne cannot be in both places");
  });

  test("without the road, the wall does not claim to know", () => {
    const unfiled = lay((file) => ({ ...file, travel: [] }));
    expect(ask("apart", unfiled)).toEqual([]);
  });

  test("who had the opportunity", () => {
    const stands = Object.fromEntries(
      opportunityFor(story, "murder").map((o) => [
        nameOf(story, o.person),
        [o.stands, o.because?.id ?? null, o.word?.id ?? null],
      ]),
    );
    expect(stands).toEqual({
      "Ruth Thorne": ["could not", "sits", "ruth-says"],
      "Edmund Thorne": ["there", "murder", null],
      "Julian Thorne": ["could not", "sits", null],
      "Ines Marlow": ["there", "murder", null],
      // Only her own word and Ruth's put Mrs Pell indoors.
      "Mrs Pell": ["could", "rings", "ruth-says"],
      "Tom Abel": ["could not", "dominoes", "tom-says"],
      "Constable Wren": ["not known", null, null],
      "the landlord": ["could not", "dominoes", null],
    });
  });

  test("everybody's place at ten, as it was and as it is told", () => {
    const at = placesAt(story, 22 * 60);
    const where = (id: string) => [
      at.get(id)?.filed?.place ?? null,
      at.get(id)?.said?.place ?? null,
    ];
    expect(where("ines")).toEqual(["boathouse", "surgery"]);
    expect(where("tom")).toEqual(["anchor", "anchor"]);
    expect(where("pell")[0]).toBeNull();
  });
});

describe("what the reader suspects", () => {
  const killer = suspicionOf(story, story.file.questions[0]);
  const standing = (at: number) =>
    killer.tracks
      .filter((track) => standingAt(track, at).stands)
      .map((track) => track.answer.text);

  test("theories fall as the chapters tell them", () => {
    expect(standing(0)).toHaveLength(4);
    const after = (key: string) => story.scenes[sceneOf(key) + 1].start - 1;
    // Chapter two sits with Julian; chapter three hears Tom out.
    expect(standing(after("s-library"))).toEqual([
      "Ines Marlow",
      "Tom Abel",
      "Mrs Pell",
    ]);
    expect(standing(after("s-tom"))).toEqual(["Ines Marlow", "Mrs Pell"]);
    // By chapter four everybody has an alibi, Ines too.
    expect(standing(after("s-said"))).toEqual([]);
  });

  test("the culprit cannot be guessed while her alibi stands", () => {
    expect(verdictOn(story, killer)).toMatchObject({
      kind: "ruled out",
      by: [{ source: "ines-says" }],
    });
    // Found out a chapter earlier, she can be.
    const fair = lay((file) => ({
      ...file,
      items: file.items.map((item) =>
        item.id === "ines-says"
          ? {
              ...item,
              tellings: item.tellings.map((t) =>
                t.how === "pays" ? { ...t, anchor: file.scenes[9].anchor } : t,
              ),
            }
          : item,
      ),
    }));
    expect(
      verdictOn(fair, suspicionOf(fair, fair.file.questions[0])).kind,
    ).toBe("fair");
  });

  test("the thief is the only one left from the first chapter on", () => {
    const [easy] = ask("too easy");
    expect(easy.say).toContain("Only Julian Thorne is left");
    expect(easy.passages[0].quote).toStartWith("Ruth and her uncle stood in");
  });

  test("a false trail points until it is explained", () => {
    const tom = killer.tracks.find((t) => t.answer.id === "a-tom")!;
    const [oilskin] = tom.weights.filter((w) => w.source === "oilskin");
    expect(standingAt(tom, oilskin.from).points).toBe(1);
    expect(standingAt(tom, oilskin.until).points).toBe(0);
  });
});

describe("because, therefore", () => {
  test("only the watch has nothing behind it", () => {
    expect(ask("no cause").map((q) => q.items[0])).toEqual(["watch"]);
  });

  test("what falls if the threat is cut", () => {
    const falls = fallsWith(story, "threat");
    const how = Object.fromEntries(falls.map((f) => [f.id, f.how]));
    expect(how["turns-back"]).toBe("falls");
    expect(how.murder).toBe("falls");
    expect(how.unanswered).toBe("falls");
    expect(how.finds).toBe("falls");
    expect(how.dominoes).toBeUndefined();
    const lost = falls.flatMap((f) => toldIn(story, f.id));
    expect(lost.map((p) => p.quote)).toContain("I killed him");
  });

  test("one of two causes gone only weakens what they hold up", () => {
    expect(
      fallsWith(story, "sets-out").find((f) => f.id === "turns-back")?.how,
    ).toBe("weakens");
  });

  test("a cause filed after its effect is caught", () => {
    const wrong = lay((file) => ({
      ...file,
      items: file.items.map((item) =>
        item.id === "will" ? { ...item, causes: ["murder"] } : item,
      ),
    }));
    expect(ask("backwards", wrong)[0].items).toEqual(["murder", "will"]);
  });
});

describe("laws", () => {
  test("the road is under water at half past ten", () => {
    const [law] = ask("law");
    expect(law.say).toBe(
      "“Julian walks over the causeway” goes against “The sea has the road”",
    );
    expect(law.why).toBe(
      "It holds from 1 am to 9 pm, and this is between half past ten and a quarter to eleven at night.",
    );
  });

  test("Ines crossed in time, and the bad will is a known exception", () => {
    const tide = story.items.get("tide")!;
    expect(usesOf(story, tide).map((u) => [u.id, u.checks[0].holds])).toEqual([
      ["sets-out", "yes"],
      ["crosses", "no"],
    ]);
    const [will] = usesOf(story, story.items.get("witnesses")!);
    expect(will).toMatchObject({
      id: "will",
      excused: true,
      checks: [{ limit: "witnesses", holds: "no" }],
    });
  });
});

test("two quotations show what the text has said two ways", () => {
  const [eyes] = ask("two ways");
  expect(eyes.say).toBe("Mrs Pell’s eyes: grey, and brown");
  expect(eyes.passages.map((p) => [p.quote, sayScene(story, p.scene)])).toEqual(
    [
      ["Mrs Pell’s grey eyes", "1. The Low Causeway, scene 1"],
      ["Mrs Pell’s brown eyes", "5. The Anchor, scene 2"],
    ],
  );
});

describe("what if it was Tom?", () => {
  const input = { file: example.file, names: example.names, chapters };
  const whatIf = whatIfAnswer(example.file, "q-killer", "a-tom")!;
  const tried = tryWhatIf(input, story, whatIf);

  test("it names the passages that would have to change", () => {
    expect(whatIf.name).toBe("What if it was Tom Abel?");
    expect(tried.passages.map((b) => b.passage!.quote)).toEqual([
      "Tom Abel sat there from nine until eleven",
      "You told us nobody crosses",
      "I killed him",
    ]);
  });

  test("and the clues and alibis that would stop working", () => {
    const things = tried.things.map((b) => b.say);
    expect(things).toContain(
      "Tom was at the Anchor: that would have to be a lie",
    );
    expect(things).toContain(
      "“The doctor came in ten minutes” points to Ines Marlow, and would have to be explained",
    );
    expect(things).toContain(
      "Tom plays dominoes at the Anchor: this shows Tom Abel somewhere else",
    );
    expect(tried.raised.map((q) => q.kind)).toContain("apart");
  });

  test("nothing filed changes until it is kept", () => {
    expect(story.file.questions[0].truth).toBe("a-ines");
    const kept = keepWhatIf(
      { ...example.file, whatIfs: [whatIf] },
      whatIf,
      tried,
    );
    expect(kept.whatIfs).toEqual([]);
    expect(kept.questions[0].truth).toBe("a-tom");
    expect(kept.items.find((i) => i.id === "murder")).toMatchObject({
      label: "Tom kills Edmund",
      who: ["tom", "edmund"],
    });
    // The text still says Ines, so its passages ask to be mended.
    const now = lay(() => kept);
    expect(
      ask("mend", now)
        .map((q) => q.passages[0].quote)
        .sort(),
    ).toEqual(["I killed him", "Tom Abel sat there from nine until eleven"]);
  });

  test("cutting a happening shows everything it held up", () => {
    const cut = tryWhatIf(input, story, {
      changes: [{ do: "cut", item: "turns-back" }],
    });
    expect(cut.passages.map((b) => b.passage!.quote)).toContain(
      "you put out your lantern and came back",
    );
    expect(cut.things.map((b) => b.say)).toContain(
      "“Nobody answered at the surgery” falls: it rested on “Ines puts out her lantern and turns back”",
    );
  });

  test("a truth is kept without the order it was tried in, and that stays set aside", () => {
    const order = {
      do: "order" as const,
      scenes: story.scenes.map((s) => s.key).reverse(),
    };
    const both = {
      id: "w",
      name: "What if it was Tom?",
      createdAt: 1,
      changes: [
        ...whatIfAnswer(example.file, "q-killer", "a-tom")!.changes,
        order,
      ],
    };
    const kept = keepWhatIf(
      { ...example.file, whatIfs: [both] },
      both,
      tryWhatIf(input, story, both),
    );
    expect(kept.questions[0].truth).toBe("a-tom");
    expect(kept.whatIfs.map((w) => w.changes)).toEqual([[order]]);
  });

  test("a time that brings a calendar brings it on trial, and into what is kept", () => {
    const file: StoryFile = { ...example.file, day1: undefined };
    const plain = { ...input, file };
    const base = buildStory(plain);
    const read = readWhenText("Tuesday 4 November, at nine at night", {
      day: 1,
    });
    const { when, day1 } = filedWhen(read);
    const change = { do: "change" as const, item: "murder", set: { when } };
    const earlier = {
      id: "w",
      name: "Earlier",
      createdAt: 1,
      changes: [change],
      day1,
    };
    const tried = tryWhatIf(plain, base, earlier);
    expect(sayDay(3, tried.story.file.day1)).toBe("Thu 6 November");
    expect(keepWhatIf(file, earlier, tried).day1).toBe(day1);
    // Folded with a later change, kept through storage, and moved with its wall.
    const more = withChange(earlier, {
      do: "change",
      item: "murder",
      set: { where: "library" },
    });
    expect(more.changes).toEqual([
      { ...change, set: { when, where: "library" } },
    ]);
    const stored = readStory(
      JSON.parse(JSON.stringify({ ...file, whatIfs: [more] })),
    );
    expect(stored.whatIfs[0]).toEqual(more);
    const [moved] = turnStory(stored, { shift: 2 * 1440 }).whatIfs;
    expect(moved.changes[0]).toMatchObject({
      set: { when: { from: when.from! + 2 * 1440 } },
    });
    expect(sayDay(3, moved.day1)).toBe("Tue 4 November");
    // A calendar the wall has already is not overruled by a poorer one.
    expect(tryWhatIf(input, story, earlier).story.file.day1).toBe(
      example.file.day1,
    );
  });

  test("the calendar comes along only with a time that is said in it", () => {
    const file: StoryFile = { ...example.file, day1: undefined };
    const over = (changes: StoryChange[], wall = file) =>
      applyWhatIf(wall, { changes, day1: "1924-11-04" }).file;
    const dated: StoryChange = {
      do: "change",
      item: "murder",
      set: {
        when: { text: "4 November, at ten at night", from: 1320, to: 1320 },
      },
    };
    expect(over([dated]).day1).toBe("1924-11-04");
    expect(
      over([
        {
          do: "add",
          item: { ...example.file.items[0], id: "new", when: dated.set.when },
        },
      ]).day1,
    ).toBe("1924-11-04");
    const added = { ...example.file.items[0], id: "new", when: undefined };
    expect(
      over([
        { do: "add", item: added },
        { ...dated, item: "new" },
      ]).day1,
    ).toBe("1924-11-04");
    expect(
      over([{ do: "change", item: "murder", set: { where: "library" } }]).day1,
    ).toBeUndefined();
    expect(over([{ ...dated, item: "gone" }]).day1).toBeUndefined();
    // The wall came to count from another day since: the date stays the date.
    const later = over([dated], { ...file, day1: "1924-11-01" });
    expect(later.day1).toBe("1924-11-01");
    expect(later.items.find((i) => i.id === "murder")!.when!.from).toBe(
      3 * 1440 + 1320,
    );
  });

  test("another answer goes together with who did the deed, and with nothing else", () => {
    const [answer, deed] = whatIf.changes;
    const crosses: StoryChange = {
      do: "change",
      item: "crosses",
      set: { where: "library" },
    };
    expect(partsOf(example.file, [crosses, answer, deed])).toEqual([
      [crosses],
      [answer, deed],
    ]);
    // Carried to another place as well, the deed keeps that when the answer is put back.
    const hall: StoryChange = {
      do: "change",
      item: "murder",
      set: { where: "hall" },
    };
    const both = withChange(whatIf, hall).changes;
    expect(both).toHaveLength(2);
    expect(partsOf(example.file, both)).toEqual([[answer, deed], [hall]]);
    // An answer that names nobody brings nothing along.
    const sayso: StoryChange = {
      do: "change",
      item: "murder",
      set: { label: "Edmund is killed" },
    };
    expect(
      partsOf(example.file, [{ do: "answer", question: "q-killer" }, sayso]),
    ).toEqual([[{ do: "answer", question: "q-killer" }], [sayso]]);
  });

  test("another order of telling raises and settles its own queries", () => {
    // The hall scene, read just before the last one: the clue is close at hand.
    const keys = story.scenes.map((s) => s.key);
    const order = keys.filter((k) => k !== "s-hall");
    order.splice(order.indexOf("s-told"), 0, "s-hall");
    const { settled, raised } = tryWhatIf(input, story, {
      changes: [{ do: "order", scenes: order }],
    });
    expect(settled.map((q) => q.kind)).toContain("once");
    expect(raised.map((q) => q.kind)).toContain("close");
    // The manuscript, and the wall itself, keep their order.
    expect(story.scenes.map((s) => s.key)).toEqual(keys);
  });

  test("a happening dragged to another hour breaks what it should", () => {
    const at = (item: string, text: string, from: number): StoryChange => ({
      do: "change",
      item,
      set: { when: { text, from, to: from } },
    });
    const { raised, settled } = tryWhatIf(input, story, {
      changes: [at("crosses", "at eight", 1200), at("brandy", "at nine", 1260)],
    });
    expect(settled.map((q) => q.kind)).toEqual(
      expect.arrayContaining(["apart", "law"]),
    );
    // But at nine he is forty minutes from the library he burnt the will in at
    // half past eight, and from Ruth at a quarter to ten he is not.
    expect(raised.map((q) => q.items)).toContainEqual(["brandy", "takes-will"]);
    expect(raised.map((q) => q.kind)).toContain("ruled out");
  });
});

test("a long novel is laid out and checked without a wait", () => {
  const { file, names, chapters } = longNovel();
  const { items } = file;
  const input = {
    file,
    names,
    chapters: chapters.map((c) => chapterFromHtml(c.folio, c.title, c.html)),
  };
  const first = performance.now();
  const big = buildStory(input);
  queriesOf(big);
  const cold = performance.now() - first;
  // A drag asks for all of it again on every step.
  const again = performance.now();
  for (let i = 0; i < 5; i++)
    queriesOf(
      buildStory({
        ...input,
        file: {
          ...file,
          items: items.map((item, n) =>
            n === 101 ? { ...item, when: { from: i, to: i } } : item,
          ),
        },
      }),
    );
  const warm = (performance.now() - again) / 5;
  expect(big.scenes).toHaveLength(100);
  expect(big.words).toBeGreaterThan(85_000);
  expect([...big.tellings.values()].flat().every((t) => !t.lost)).toBe(true);
  console.info(
    `long novel: ${cold.toFixed(0)} ms first, ${warm.toFixed(0)} ms after a change`,
  );
  expect(cold).toBeLessThan(2500);
  expect(warm).toBeLessThan(400);
});

describe("a half-filled wall", () => {
  const only = (ids: string[], more: Partial<StoryFile> = {}) =>
    lay((file) => ({
      ...file,
      items: file.items.filter((item) => ids.includes(item.id)),
      questions: [],
      scenes: [],
      profiles: [],
      travel: [],
      ...more,
    }));

  test("an empty one asks nothing", () => {
    expect(queriesOf(only([]))).toEqual([]);
  });

  test("a happening with no time is kept, and said to have none", () => {
    const bare = lay((file) => ({
      ...file,
      items: [{ ...file.items[9], when: undefined, causes: undefined }],
      questions: file.questions,
      scenes: [],
    }));
    expect(bare.undated).toEqual(["murder"]);
    expect(opportunityFor(bare, "murder")).toEqual([]);
    expect(
      verdictOn(bare, suspicionOf(bare, bare.file.questions[0])).kind,
    ).toBe("nothing told");
    expect(queriesOf(bare).map((q) => q.kind)).toEqual(["no cause"]);
  });

  test("before and after put happenings in order without a clock", () => {
    const ordered = lay((file) => ({
      ...file,
      items: file.items
        .filter((item) => ["murder", "finds", "threat"].includes(item.id))
        .map((item) => ({
          ...item,
          causes: undefined,
          when:
            item.id === "murder"
              ? { text: "ten", from: 1320, to: 1320 }
              : item.id === "finds"
                ? { after: ["murder"] }
                : { text: "earlier", before: ["murder"] },
        })),
    }));
    expect(ordered.order).toEqual(["threat", "murder", "finds"]);
    expect(ordered.clashes.size).toBe(0);
  });
});
