import { describe, expect, test } from "bun:test";
import { DOMSerializer, Schema, type Node as PMNode } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
// @ts-expect-error — jsdom ships JS only; no @types/jsdom is installed.
import { JSDOM } from "jsdom";
import { diffBlocks } from "../../../utils/block-diff";
import {
  applyRestores,
  changeGutterKey,
  changeGutterPlugin,
  getChanges,
  readBlocks,
  toLiveHunks,
} from "./change-gutter";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: {
      group: "block",
      content: "inline*",
      toDOM: () => ["p", 0],
    },
    text: { group: "inline" },
  },
  marks: { em: { toDOM: () => ["em", 0] } },
});

const doc = (...blocks: string[]) =>
  schema.node(
    "doc",
    null,
    blocks.map((text) =>
      schema.node("paragraph", null, text ? [schema.text(text)] : []),
    ),
  );

function withChanges(before: PMNode, after: PMNode) {
  const b = readBlocks(before);
  const a = readBlocks(after);
  const hunks = diffBlocks({
    before: b.keys,
    after: a.keys,
    beforeText: b.texts,
    afterText: a.texts,
  });
  const live = toLiveHunks(b, a, hunks, after.content.size);
  const state = EditorState.create({
    doc: after,
    plugins: [changeGutterPlugin()],
  });
  return state.apply(
    state.tr.setMeta(changeGutterKey, { type: "set", hunks: live }),
  );
}

function html(node: PMNode) {
  const { document } = new JSDOM("").window;
  const div = document.createElement("div");
  div.append(
    DOMSerializer.fromSchema(schema).serializeFragment(node.content, {
      document,
    }),
  );
  return div.innerHTML;
}

describe("change gutter", () => {
  const before = doc(
    "Opening line.",
    "The quiet harbour slept.",
    "Middle line.",
    "Gone tomorrow.",
    "Closing line.",
  );
  const after = doc(
    "Opening line.",
    "The loud harbour slept.",
    "Middle line.",
    "Closing line.",
    "A brand new ending.",
  );

  test("finds one hunk per changed run, positioned on the right blocks", () => {
    const state = withChanges(before, after);
    const changes = getChanges(state);
    expect(changes.map((c) => c.kind)).toEqual([
      "modified",
      "removed",
      "added",
    ]);
    const [modified, removed, added] = changes;
    expect(state.doc.textBetween(modified!.from, modified!.to)).toBe(
      "The loud harbour slept.",
    );
    expect(state.doc.textBetween(added!.from, added!.to)).toBe(
      "A brand new ending.",
    );
    // The removal sits right before the closing line.
    expect(
      state.doc.textBetween(removed!.from, state.doc.content.size, "|"),
    ).toBe("Closing line.|A brand new ending.");
    // The changed word itself is highlighted, nothing else.
    expect(
      modified!.words.map(([a, b]) => state.doc.textBetween(a, b)),
    ).toEqual(["loud"]);
  });

  test("marks are decorations only: the saved text is untouched", () => {
    const state = withChanges(before, after);
    expect(state.doc.eq(after)).toBe(true);
    expect(html(state.doc)).not.toContain("tw-chg");
    const deco = changeGutterKey.getState(state)!.deco;
    expect(deco.find().length).toBeGreaterThan(0);
  });

  test("restoring every change gives back the previous text exactly", () => {
    const state = withChanges(before, after);
    const restored = applyRestores(state.tr, getChanges(state)).doc;
    expect(restored.eq(before)).toBe(true);
  });

  test("restoring one change leaves the others marked and in place", () => {
    let state = withChanges(before, after);
    const removed = getChanges(state).find((c) => c.kind === "removed")!;
    const tr = applyRestores(state.tr, [removed]).setMeta(changeGutterKey, {
      type: "drop",
      ids: [removed.id],
    });
    state = state.apply(tr);
    expect(state.doc.textContent).toContain("Gone tomorrow.");
    const left = getChanges(state);
    expect(left.map((c) => c.kind)).toEqual(["modified", "added"]);
    const added = left[1]!;
    expect(state.doc.textBetween(added.from, added.to)).toBe(
      "A brand new ending.",
    );
  });

  test("marks follow the text as the writer types above them", () => {
    let state = withChanges(before, after);
    state = state.apply(state.tr.insertText("Very ", 1));
    const added = getChanges(state).find((c) => c.kind === "added")!;
    expect(state.doc.textBetween(added.from, added.to)).toBe(
      "A brand new ending.",
    );
  });

  test("deleting a changed passage outright drops its marker", () => {
    let state = withChanges(before, after);
    const added = getChanges(state).find((c) => c.kind === "added")!;
    state = state.apply(state.tr.delete(added.from, added.to));
    expect(getChanges(state).some((c) => c.kind === "added")).toBe(false);
  });

  test("keep all clears every marker without touching the text", () => {
    let state = withChanges(before, after);
    state = state.apply(state.tr.setMeta(changeGutterKey, { type: "clear" }));
    expect(getChanges(state)).toEqual([]);
    expect(state.doc.eq(after)).toBe(true);
  });
});

describe("change gutter in a live editor", () => {
  test("a newer copy is marked in the gutter, peeks inline, restores as an edit, and never opens a dialog", async () => {
    const { withEditor } = await import("../test-harness");
    const gutter = await import("./change-gutter");
    await withEditor(
      {
        content:
          "<p>First passage.</p><p>The quiet harbour slept.</p><p>Last passage.</p>",
      },
      async ({ editor, host }) => {
        gutter.__resetChangeGutter();
        const handle = gutter.attachChangeGutter(editor, "piece-1");
        gutter.markIncomingChange("piece-1");
        editor.commands.setContent(
          "<p>First passage.</p><p>The loud harbour slept.</p><p>Last passage.</p><p>A new ending.</p>",
          { emitUpdate: false },
        );
        handle.consume("piece-1");
        // Worker-less test env: the diff runs at the next idle slot.
        for (let i = 0; i < 20 && !gutter.getChanges(editor.state).length; i++)
          await new Promise((r) => setTimeout(r, 10));

        expect(gutter.getChanges(editor.state).map((c) => c.kind)).toEqual([
          "modified",
          "added",
        ]);
        expect(host.querySelectorAll(".tw-chg").length).toBe(2);
        expect(host.querySelector(".tw-chg-word")?.textContent).toBe("loud");
        expect(editor.getHTML()).not.toContain("tw-chg");
        const status = host.parentElement!.querySelector(".tw-chg-status");
        expect(status?.textContent).toContain(
          "2 changes since this device last synced",
        );
        // Nothing opened by itself.
        expect(
          document.querySelector("dialog, [aria-modal='true'], .tw-chg-peek"),
        ).toBeNull();

        // Open the first change: the peek is inside the manuscript's flow.
        const first = gutter.getChanges(editor.state)[0]!;
        gutter.openChange(editor.view, first.id);
        const peek = host.querySelector(".tw-chg-peek");
        expect(peek).not.toBeNull();
        expect(editor.view.dom.contains(peek)).toBe(true);
        expect(peek!.querySelector("del")?.textContent).toBe("quiet");
        expect(peek!.querySelector("ins")?.textContent).toBe("loud");

        // Restore previous: an ordinary, undoable edit that would save.
        let updates = 0;
        editor.on("update", () => updates++);
        (
          [...peek!.querySelectorAll("button")].find(
            (b) => b.textContent === "Restore previous",
          ) as HTMLButtonElement
        ).click();
        expect(updates).toBe(1);
        expect(editor.getText()).toContain("The quiet harbour slept.");
        expect(gutter.getChanges(editor.state).map((c) => c.kind)).toEqual([
          "added",
        ]);
        expect(host.querySelector(".tw-chg-peek")).toBeNull();

        gutter.keepAllChanges(editor.view);
        expect(host.querySelector(".tw-chg, .tw-chg-status")).toBeNull();
        expect(editor.getText()).toContain("A new ending.");
        handle.destroy();
      },
    );
  });
});

test("a wholesale replace with identical text keeps the marks", () => {
  const before = doc("One.", "Two.", "Three.");
  const after = doc("One.", "Two, revised.", "Three.");
  let state = withChanges(before, after);
  state = state.apply(
    state.tr.replaceWith(
      0,
      state.doc.content.size,
      doc("One.", "Two, revised.", "Three.").content,
    ),
  );
  const [change] = getChanges(state);
  expect(change && state.doc.textBetween(change.from, change.to)).toBe(
    "Two, revised.",
  );
});

test("a newer copy installed before the route announces it is still diffed against the earlier text", async () => {
  const { withEditor } = await import("../test-harness");
  const gutter = await import("./change-gutter");
  await withEditor(
    { content: "<p>Alpha.</p><p>Beta.</p>" },
    async ({ editor }) => {
      gutter.__resetChangeGutter();
      const handle = gutter.attachChangeGutter(editor, "piece-2");
      // Another code path (the Typst session) swaps the text in first...
      editor.commands.setContent("<p>Alpha.</p><p>Beta, revised.</p>", {
        emitUpdate: false,
      });
      // ...and only then does the route announce the synced copy.
      gutter.markIncomingChange("piece-2");
      handle.consume("piece-2");
      for (let i = 0; i < 20 && !gutter.getChanges(editor.state).length; i++)
        await new Promise((r) => setTimeout(r, 10));
      expect(gutter.getChanges(editor.state).map((c) => c.kind)).toEqual([
        "modified",
      ]);
      handle.destroy();
    },
  );
});
