import { describe, expect, test } from "bun:test";
import {
  logFromThreads,
  mergeRoomLog,
  readBriefRoomDraft,
  readRoomLog,
  ROOM_LOG_MAX,
  type RoomLogLine,
} from "./room-log";

const line = (id: string, at: number, extra: Partial<RoomLogLine> = {}) => ({
  id,
  speakerId: "reader",
  text: `line ${id}`,
  at,
  ...extra,
});

describe("room log", () => {
  test("keeps only lines that can be shown", () => {
    expect(readRoomLog(null)).toEqual([]);
    expect(readRoomLog("no")).toEqual([]);
    expect(
      readRoomLog([
        line("a", 1),
        { id: "", speakerId: "reader", text: "no id" },
        { id: "b", speakerId: "reader", text: "   " },
        { id: "c", speakerId: 4, text: "bad speaker" },
        null,
        { id: "d", speakerId: "writer", text: "kept", field: "audience" },
        { id: "e", speakerId: "writer", text: "kept", field: "nonsense" },
      ]),
    ).toEqual([
      line("a", 1),
      { id: "d", speakerId: "writer", text: "kept", at: 0, field: "audience" },
      { id: "e", speakerId: "writer", text: "kept", at: 0 },
    ]);
  });

  test("merging is idempotent and ordered by time", () => {
    const first = mergeRoomLog([], [line("b", 2), line("a", 1)]);
    expect(first.map((entry) => entry.id)).toEqual(["a", "b"]);
    const again = mergeRoomLog(first, [line("a", 1), line("c", 3)]);
    expect(again.map((entry) => entry.id)).toEqual(["a", "b", "c"]);
  });

  test("a repeated line takes the newer text and keeps its place", () => {
    const merged = mergeRoomLog(
      [line("a", 1), line("b", 2)],
      [{ ...line("a", 1), text: "said again" }],
    );
    expect(merged).toEqual([
      { ...line("a", 1), text: "said again" },
      line("b", 2),
    ]);
  });

  test("lines said in the same instant keep the order they were said in", () => {
    const merged = mergeRoomLog([], [line("q", 5), line("r", 5), line("s", 5)]);
    expect(merged.map((entry) => entry.id)).toEqual(["q", "r", "s"]);
  });

  test("the oldest lines fall off a full log", () => {
    const many = Array.from({ length: ROOM_LOG_MAX + 5 }, (_, i) =>
      line(`l${i}`, i),
    );
    const merged = mergeRoomLog([], many);
    expect(merged).toHaveLength(ROOM_LOG_MAX);
    expect(merged[0].id).toBe("l5");
  });

  test("the brief's threads carry their question into the log", () => {
    expect(
      logFromThreads({
        audience: [{ id: "a", speakerId: "reader", text: "Which funder?" }],
        goal: [
          { id: "g", speakerId: "writer", text: "Two things?", at: 9 },
          { id: "", speakerId: "devil", text: "dropped" },
        ],
      }),
    ).toEqual([
      {
        id: "a",
        speakerId: "reader",
        text: "Which funder?",
        at: 0,
        field: "audience",
      },
      {
        id: "g",
        speakerId: "writer",
        text: "Two things?",
        at: 9,
        field: "goal",
      },
    ]);
  });

  test("a recovery copy's room is reduced to what can be trusted", () => {
    expect(readBriefRoomDraft(undefined)).toEqual({
      threads: {},
      pressed: {},
      presses: {},
    });
    expect(
      readBriefRoomDraft({
        threads: {
          audience: [line("a", 1), { id: "x" }],
          nonsense: [line("n", 1)],
          goal: "not a list",
        },
        pressed: { audience: "Funders, mostly.", goal: 4 },
        presses: { audience: 2, goal: -1, tone: 400 },
      }),
    ).toEqual({
      threads: { audience: [line("a", 1, { field: "audience" })] },
      pressed: { audience: "Funders, mostly." },
      presses: { audience: 2, tone: 9 },
    });
  });
});
