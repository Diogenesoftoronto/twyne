import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { ownFace, sortUploads } from "./own-faces";

const load = async (name: string) => ({
  name,
  bytes: new Uint8Array(
    await readFile(new URL(`../../assets/typst/${name}`, import.meta.url)),
  ),
});
const prime = await Promise.all(
  ["Regular", "Bold", "Italic"].map((style) =>
    load(`courierprime-CourierPrime-${style}.ttf`),
  ),
);

test("files of one family become one typeface, read from the files themselves", async () => {
  const { faces, refused } = sortUploads([
    ...prime,
    await load("lora-Lora-Regular.ttf"),
  ]);
  expect(refused).toEqual([]);
  expect(faces.map(({ id, files }) => [id, files.length])).toEqual([
    ["own-courier-prime", 3],
    ["own-lora", 1],
  ]);
  const face = ownFace(faces[0])!;
  expect(face).toMatchObject({
    own: true,
    label: "Courier Prime",
    kind: "mono",
  });
  expect(face.files.map(({ weight, italic }) => [weight, italic])).toEqual([
    [400, false],
    [700, false],
    [400, true],
  ]);
  // Every file a setting asks for is there to be sent.
  for (const { file } of face.files)
    expect(face.data[file].length).toBeGreaterThan(10_000);
});

test("a file that cannot be used is refused by name and with the reason", async () => {
  const { faces, refused } = sortUploads([
    { name: "notes.ttf", bytes: new TextEncoder().encode("not a font at all") },
    await load("lora-Lora-wght.ttf"),
  ]);
  expect(faces).toEqual([]);
  expect(refused).toHaveLength(2);
  expect(refused[0]).toStartWith("notes.ttf: ");
  expect(refused[1]).toContain("a variable font prints in one weight only");
});

test("a font whose licence forbids embedding never reaches a page", () => {
  const { name, bytes } = prime[0];
  const locked = bytes.slice();
  const view = new DataView(locked.buffer);
  for (let at = 0; at < view.getUint16(4); at++) {
    const entry = 12 + at * 16;
    if (String.fromCharCode(...locked.subarray(entry, entry + 4)) === "OS/2")
      view.setUint16(view.getUint32(entry + 8) + 8, 0x0002);
  }
  expect(sortUploads([{ name, bytes: locked }])).toMatchObject({
    faces: [],
    refused: [`${name}: its licence does not allow it inside a PDF.`],
  });
});

test("a damaged copy in storage is no typeface", () => {
  expect(
    ownFace({
      id: "own-x",
      files: [{ name: "x.ttf", bytes: new Uint8Array(40) }],
      addedAt: 0,
    }),
  ).toBeNull();
});
