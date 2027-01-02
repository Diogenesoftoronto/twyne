import { describe, expect, test } from "bun:test";
import {
  openWorkingRoom,
  parseRoomParam,
  placeInLine,
  takeWorkingRoomRequest,
  workingRoom,
  WORKING_ROOM_EVENT,
  WORKING_ROOMS,
} from "./working-rooms";

describe("working rooms", () => {
  test("every room is listed once", () => {
    const ids = WORKING_ROOMS.map((room) => room.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(workingRoom(id).id).toBe(id);
  });

  test("a link names a room and what to open on", () => {
    expect(parseRoomParam("story")).toEqual({ room: "story" });
    expect(parseRoomParam("composing:cover")).toEqual({
      room: "composing",
      focus: "cover",
    });
    // A focus may itself contain a colon.
    expect(parseRoomParam("story:clue:7")).toEqual({
      room: "story",
      focus: "clue:7",
    });
    expect(parseRoomParam("composing:")).toEqual({ room: "composing" });
    expect(parseRoomParam("kitchen")).toBeNull();
    expect(parseRoomParam("")).toBeNull();
    expect(parseRoomParam(null)).toBeNull();
  });

  test("a request made before the frame is ready is kept, once", () => {
    // A window of its own: other tests in the same run bring theirs, with their
    // own idea of an Event.
    const heard: unknown[] = [];
    let listening = false;
    const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        dispatchEvent: (event: Event) => {
          if (listening && event.type === WORKING_ROOM_EVENT)
            heard.push(takeWorkingRoomRequest());
          return true;
        },
      },
    });
    try {
      openWorkingRoom("story", "clue:7");
      expect(takeWorkingRoomRequest()).toEqual({
        room: "story",
        focus: "clue:7",
      });
      expect(takeWorkingRoomRequest()).toBeNull();

      listening = true;
      openWorkingRoom("scene");
      expect(heard).toEqual([{ room: "scene", focus: undefined }]);
      expect(takeWorkingRoomRequest()).toBeNull();
    } finally {
      if (previous) Object.defineProperty(globalThis, "window", previous);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });

  test("the way back quotes the words around the caret", () => {
    const line =
      "She set the umbrella by the door, still wet, and said nothing.";
    const place = placeInLine(line, line.indexOf("still"));
    expect(place).toEqual({
      before: "…umbrella by the door, ",
      after: "still wet, and said…",
    });
  });

  test("a short line is quoted whole, and an empty one not at all", () => {
    expect(placeInLine("Rain.", 5)).toEqual({ before: "Rain.", after: "" });
    expect(placeInLine("   ", 1)).toBeNull();
    expect(placeInLine("", 0)).toBeNull();
    // A caret past the end is held to the line.
    expect(placeInLine("Rain.", 99)).toEqual({ before: "Rain.", after: "" });
  });
});
