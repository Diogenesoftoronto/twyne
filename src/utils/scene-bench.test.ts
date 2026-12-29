import { describe, expect, test } from "bun:test";
import {
  createSceneInventory,
  createScenePicturePrompt,
  createSceneReadingPrompt,
  MAX_SCENE_CHARACTERS,
  type ScenePassage,
} from "./scene-bench";

const passage: ScenePassage = {
  id: "scene-test",
  sourceOffset: 73,
  text: "At midnight, Mara crossed the kitchen. A lamp flickered above the doorway. She heard footsteps outside. She needed the letter, but the door was blocked.",
};

describe("scene inventory evidence", () => {
  test("keeps every quote tied to exact UTF-16 source offsets", () => {
    const source = {
      ...passage,
      text: "  🪟 The lamp flickered.\n\nMara crossed the room.  ",
    };
    const inventory = createSceneInventory(source);
    expect(inventory.status).toBe("ready");
    expect(inventory.spans).toHaveLength(2);
    for (const span of inventory.spans) {
      expect(source.text.slice(span.start, span.end)).toBe(span.text);
      expect(span.sourceOffset).toBe(source.sourceOffset + span.start);
    }
  });

  test("identical sentences keep distinct locations", () => {
    const source = {
      ...passage,
      text: "The lamp flickered. The lamp flickered.",
    };
    const inventory = createSceneInventory(source);
    expect(inventory.spans[0].text).toBe(inventory.spans[1].text);
    expect(inventory.spans[0].sourceOffset).not.toBe(
      inventory.spans[1].sourceOffset,
    );
    expect(inventory.dimensions.light.map((cue) => cue.spanId)).toEqual([
      "span-0",
      "span-1",
    ]);
  });

  test("unrecognized or non-English details stay unclassified", () => {
    const inventory = createSceneInventory({
      ...passage,
      text: "La pièce était sombre. Rien ne bougeait.",
    });
    expect(inventory.status).toBe("ready");
    expect(Object.values(inventory.dimensions).flat()).toHaveLength(0);
    expect(inventory.passage.text).toContain("sombre");
  });

  test("local cues remain labeled cues, including figurative language", () => {
    const inventory = createSceneInventory({
      ...passage,
      text: "She heard the news. The light of reason returned.",
    });
    expect(inventory.dimensions.sound[0]).toEqual({
      spanId: "span-0",
      cue: "heard",
      provenance: "local-cue",
    });
    expect(inventory.dimensions.light[0].provenance).toBe("local-cue");
  });

  test("limits are explicit and never produce a sampled complete inventory", () => {
    for (const source of [
      { ...passage, text: "x".repeat(MAX_SCENE_CHARACTERS + 1) },
      { ...passage, sourceOffset: -1 },
      { ...passage, sourceOffset: Number.MAX_SAFE_INTEGER },
    ]) {
      const inventory = createSceneInventory(source);
      expect(inventory.status).toBe("limited");
      expect(inventory.spans).toHaveLength(0);
      expect(createScenePicturePrompt(inventory, "literal")).toBeNull();
      expect(createSceneReadingPrompt(inventory, "literal")).toBeNull();
    }
    expect(createSceneInventory({ ...passage, text: " \n " }).status).toBe(
      "empty",
    );
  });

  test("a whole scene of short sentences can be read against", () => {
    const text = "Mara crossed the room. ".repeat(200);
    const inventory = createSceneInventory({ ...passage, text });
    expect(inventory.status).toBe("ready");
    expect(inventory.spans).toHaveLength(200);
    expect(createSceneReadingPrompt(inventory, "imagined")).toContain(text);
  });
});
