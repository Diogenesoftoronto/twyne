import { expect, test } from "bun:test";
import { readDesignFile, writeDesignFile } from "./design-file";

const design = {
  name: "Quay Press essays",
  template: "magazine",
  changes: { "type.text": "eb-garamond", "colour.accent": "#0b5f8a" },
};

test("a design survives the way out and back in, under a new name tag", async () => {
  const text = await writeDesignFile(design).text();
  const { design: read, missing } = readDesignFile(text, []);
  expect(read).toMatchObject(design);
  expect(missing).toEqual([]);
  expect(readDesignFile(text, []).design.id).not.toBe(read.id);
});

test("a typeface that is not on this device is named, not lost", async () => {
  const text = await writeDesignFile({
    ...design,
    changes: { "type.display": "own-quay-sans" },
  }).text();
  const { design: read, missing } = readDesignFile(text, []);
  expect(missing).toEqual(["own-quay-sans"]);
  expect(read.changes).toEqual({ "type.display": "own-quay-sans" });
});

test("a file only brings values that a design has", async () => {
  const text = await writeDesignFile({
    ...design,
    changes: {
      "colour.accent": "red; } body { display: none",
      "type.size": 4000,
      "page.columns": 2,
      nothing: true,
    },
  }).text();
  const { changes } = readDesignFile(text, []).design;
  expect(changes["page.columns"]).toBe(2);
  expect(changes).not.toHaveProperty("nothing");
  expect(JSON.stringify(changes)).not.toContain("display");
  expect(Number(changes["type.size"] ?? 0)).toBeLessThan(100);
});

test("any other file is refused in plain words", () => {
  for (const text of ["", "{}", "[1]", "<html>", '{"kind":"other"}'])
    expect(() => readDesignFile(text, [])).toThrow(
      "This file is not a Twyne design.",
    );
});
