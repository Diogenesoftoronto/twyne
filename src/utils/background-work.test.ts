import { describe, expect, mock, test } from "bun:test";

const calls: string[] = [];
mock.module("./background-research", () => ({
  setResearchSignedIn: (value: boolean) => calls.push(`signed-in:${value}`),
  stopBackgroundResearch: () => calls.push("stop-research"),
  onDraftChanged: (text: string) => calls.push(`research:${text}`),
  researchSelection: async () => ({ ok: true, message: "done" }),
}));
mock.module("./background-room", () => ({
  stopBackgroundRoom: () => calls.push("stop-room"),
  onDraftChanged: (text: string) => calls.push(`room:${text}`),
}));

const work = await import("./background-work");

describe("background work facade", () => {
  test("is inert until the workers load, then forwards to both", async () => {
    work.setBackgroundResearchSignedIn(true);
    work.stopBackgroundWork();
    work.backgroundDraftChanged("One  two\n\nthree");
    expect(calls).toEqual([]);

    await work.loadBackgroundWork();
    expect(calls).toEqual(["signed-in:true"]);

    work.backgroundDraftChanged("One  two\n\nthree");
    work.stopBackgroundWork();
    expect(calls.slice(1)).toEqual([
      "research:One two three",
      "room:One  two\n\nthree",
      "stop-research",
      "stop-room",
    ]);
    await expect(
      work.researchSelection({ anchor: "a claim", folioId: "f" }),
    ).resolves.toEqual({ ok: true, message: "done" });
  });

  test("room read keys match the room's own key", () => {
    expect(work.roomReadKey("folio-1")).toBe("background-room-read:folio-1");
  });
});
