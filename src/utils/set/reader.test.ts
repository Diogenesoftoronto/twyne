import { describe, expect, test } from "bun:test";
import type { ScenePicture, SceneReading } from "../scene-bench";
import { manuscript } from "./fixture";
import type { SetIdea } from "./model";
import { homeOf, pageScenes } from "./page";
import {
  around,
  lineOf,
  MOST_READ,
  Reader,
  soFar,
  stands,
  type Model,
} from "./reader";
import type { SetStorage } from "./store";

const doc = manuscript(
  "# The ferry office",
  "It was ten past four. Rain ran down the glass.",
  "Mara stood at the door. She did not sit.",
  "***",
  "The office was open to the sky now. Tomas sat on the bench.",
);
const pages = pageScenes(doc);
const [office, ashes] = pages;

function memory(full = false) {
  const kept = new Map<string, unknown>();
  const storage: SetStorage = {
    load: async (key) => (kept.get(key) ?? null) as never,
    update: async (key, change) => {
      if (full) throw new DOMException("no room", "QuotaExceededError");
      const next = change((kept.get(key) ?? null) as never);
      if (next === null) kept.delete(key);
      else kept.set(key, next);
    },
    list: async (prefix) =>
      [...kept]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, value: value as never })),
  };
  return { kept, storage };
}

const READING: SceneReading = {
  items: [{ dimension: "place", detail: "a rack of oars", status: "invented" }],
};
function model(over: Partial<Model> = {}) {
  const asked: { mode?: string; ideas?: readonly SetIdea[] }[] = [];
  const by: Model = {
    draw: async (passage, mode, ideas) => {
      asked.push({ mode, ideas });
      return {
        passage,
        mode,
        mediaType: "image/png",
        base64: btoa("a picture"),
        destination: "a stand-in",
        model: "none",
        createdAt: 1,
        reading: null,
      } satisfies ScenePicture;
    },
    read: async () => READING,
    ...over,
  };
  return { by, asked };
}
const settled = async (reader: Reader) => {
  while (reader.busy) await new Promise((next) => setTimeout(next));
  await new Promise((next) => setTimeout(next));
};
const IDEA: SetIdea = { id: "i", sense: "sound", text: "a gull on the roof" };

describe("the words a picture is made from", () => {
  test("are the scene as far as the line, in its paragraphs", () => {
    expect(soFar("f", office, 2).text).toBe(
      "It was ten past four. Rain ran down the glass.\n\nMara stood at the door.",
    );
    expect(soFar("f", office, 0).text).toBe("It was ten past four.");
    expect(soFar("f", office, 99).text).toEndWith("She did not sit.");
  });

  test("the nearest whole sentences, when they do not all fit", () => {
    const { text, sourceOffset } = soFar("f", office, 3, 45);
    expect(text).toBe("Mara stood at the door. She did not sit.");
    expect(sourceOffset).toBe(office.lines[2].from);
  });

  test("a picture is read against what is written around it", () => {
    expect(around("f", office, 0).text).toBe(soFar("f", office, 3).text);
    const long = pageScenes(
      manuscript(
        ...Array.from({ length: 400 }, (_, i) =>
          `Wave ${i} broke.`.padEnd(60, "."),
        ),
      ),
    )[0];
    const { text } = around("f", long, 200);
    expect(text.length).toBeLessThanOrEqual(MOST_READ);
    expect(text).toContain("Wave 200 ");
    expect(text).toContain("Wave 260 ");
    expect(text).toContain("Wave 140 ");
  });

  test("are found on the page again, or known to be gone", () => {
    expect(lineOf(office.lines, "ran down the glass")).toBe(1);
    expect(lineOf(office.lines, "a rack of oars")).toBeNull();
    expect(stands(office, soFar("f", office, 3).text)).toBe(true);
    expect(stands(ashes, "Mara stood at the door.")).toBe(false);
  });
});

describe("the scene saved words belong to", () => {
  test("is the one that has them", () => {
    expect(homeOf(pages, "The office was open to the sky now.")).toBe(1);
    expect(homeOf(pages, "Rain ran down\nthe glass.")).toBe(0);
  });
  test("or, once they are changed, has most of them left", () => {
    expect(homeOf(pages, "The sky was open over the office, and Tomas")).toBe(
      1,
    );
    expect(homeOf(pages, "zzz")).toBe(0);
  });
});

describe("pictures from the words alone", () => {
  test("are kept where the old Scene bench kept them, then read", async () => {
    const { kept, storage } = memory();
    const reader = new Reader("f", storage);
    const { by, asked } = model();
    const id = await reader.draw(by, soFar("f", office, 1), "literal", [IDEA]);
    expect(id).toStartWith("scene-bench:picture:literal:f:");
    // What only the writer has thought of is not on the page.
    expect(asked).toEqual([{ mode: "literal", ideas: [] }]);
    await settled(reader);
    expect(kept.get(id!)).toMatchObject({ reading: READING });
    expect(await (await reader.picture(id!))!.text()).toBe("a picture");

    const again = new Reader("f", storage);
    await again.load();
    expect(again.of(pages, 0).map((one) => one.id)).toEqual([id!]);
    expect(again.of(pages, 1)).toEqual([]);
    await again.remove(id!);
    expect(kept.size).toBe(0);
  });

  test("the writer's ideas go along when a reader is to fill it in", async () => {
    const { storage } = memory();
    const { by, asked } = model();
    await new Reader("f", storage).draw(by, soFar("f", office, 1), "imagined", [
      IDEA,
    ]);
    expect(asked[0].ideas).toEqual([IDEA]);
  });

  test("a provider's own words never reach the writer", async () => {
    const { storage } = memory();
    const reader = new Reader("f", storage);
    const { by } = model({
      draw: async () => {
        throw new Error("Incorrect API key provided: sk-secret-1234");
      },
    });
    expect(
      await reader.draw(by, soFar("f", office, 1), "literal", []),
    ).toBeNull();
    expect(reader.trouble?.says).toBeTruthy();
    expect(reader.trouble?.says).not.toContain("sk-secret");
    expect(reader.busy).toBeNull();
  });

  test("one that cannot be read, or kept, is still there to look at", async () => {
    const { storage } = memory();
    const reader = new Reader("f", storage);
    const { by } = model({ read: async () => null });
    const id = await reader.draw(by, soFar("f", office, 1), "literal", []);
    await settled(reader);
    expect(reader.find(id)?.picture.reading).toBeNull();
    expect(reader.trouble?.with).toBe(id);

    const full = new Reader("f", memory(true).storage);
    const lost = await full.draw(
      model().by,
      soFar("f", office, 1),
      "literal",
      [],
    );
    expect(full.find(lost)).toBeTruthy();
    expect(full.trouble?.says).toContain("no room");
    // Reading what is kept again, as leaving the room and coming back does.
    await full.load();
    expect(full.find(lost)).toBeTruthy();
  });

  test("only one thing is asked at a time", async () => {
    const { storage } = memory();
    const reader = new Reader("f", storage);
    const { by, asked } = model();
    const first = reader.draw(by, soFar("f", office, 0), "literal", []);
    expect(
      await reader.draw(by, soFar("f", office, 1), "literal", []),
    ).toBeNull();
    await first;
    expect(asked).toHaveLength(1);
  });
});
