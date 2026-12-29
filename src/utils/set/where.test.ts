import { describe, expect, test } from "bun:test";
import { whereabouts } from "./where";

describe("where a scene says it happens", () => {
  test("its heading comes first", () => {
    expect(
      whereabouts(
        ["The street was empty.", "The street was wet."],
        "The ferry office",
      ),
    ).toEqual({ name: "ferry office", shape: "room" });
  });
  test("otherwise the place its sentences speak of most", () => {
    expect(
      whereabouts([
        "She came down to the old kitchen by the back stairs.",
        "The garden was dark.",
        "Nobody had swept the kitchen.",
      ]),
    ).toEqual({ name: "old kitchen", shape: "room" });
  });
  test("open ground is told from a room", () => {
    expect(whereabouts(["They met on the quay at six."])).toEqual({
      name: "quay",
      shape: "ground",
    });
  });
  test("somebody standing in a place is not part of its name", () => {
    expect(whereabouts(["The man in the kitchen laughed."])?.name).toBe(
      "kitchen",
    );
  });
  test("a page that names no place gets no guess", () => {
    expect(whereabouts(["He said nothing.", "Neither did she."])).toBeNull();
  });
});
