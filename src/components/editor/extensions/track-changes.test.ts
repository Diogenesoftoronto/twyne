import { describe, expect, test } from "bun:test";
import { DOMSerializer, Schema, type Node as PMNode } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
// @ts-expect-error — jsdom ships JS only; no @types/jsdom is installed.
import { JSDOM } from "jsdom";
import { diffBlocks } from "../../../utils/block-diff";
import {
  applyRestores,
  trackChangesKey,
  trackChangesPlugin,
  getChanges,
  readBlocks,
  toLiveHunks,
} from "./track-changes";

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
    plugins: [trackChangesPlugin()],
  });
  return state.apply(
    state.tr.setMeta(trackChangesKey, { type: "set", hunks: live }),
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

describe("track changes", () => {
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
    // The word it replaced stands, struck through, right before it.
    expect(modified!.dels.map((d) => d.text)).toEqual(["quiet"]);
    expect(modified!.dels[0]!.pos).toBe(modified!.words[0]![0]);
  });

  test("removed words are widgets: never in the document, its text or its HTML", () => {
    const state = withChanges(before, after);
    const deco = trackChangesKey.getState(state)!.deco;
    const widgets = deco
      .find()
      .filter(
        (d) => (d as unknown as { type: { toDOM?: unknown } }).type.toDOM,
      );
    expect(widgets.length).toBe(2); // "quiet" and the removed paragraph
    expect(state.doc.textContent).not.toContain("quiet");
    expect(state.doc.textContent).not.toContain("Gone tomorrow.");
    expect(html(state.doc)).not.toContain("quiet");
  });

  test("removed words follow the text as the writer types before them", () => {
    let state = withChanges(before, after);
    state = state.apply(state.tr.insertText("Very ", 1));
    const modified = getChanges(state).find((c) => c.kind === "modified")!;
    expect(
      state.doc.textBetween(modified.dels[0]!.pos, modified.dels[0]!.pos + 4),
    ).toBe("loud");
  });

  test("marks are decorations only: the saved text is untouched", () => {
    const state = withChanges(before, after);
    expect(state.doc.eq(after)).toBe(true);
    expect(html(state.doc)).not.toContain("tw-chg");
    const deco = trackChangesKey.getState(state)!.deco;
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
    const tr = applyRestores(state.tr, [removed]).setMeta(trackChangesKey, {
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
    state = state.apply(state.tr.setMeta(trackChangesKey, { type: "clear" }));
    expect(getChanges(state)).toEqual([]);
    expect(state.doc.eq(after)).toBe(true);
  });
});

describe("track changes in a live editor", () => {
  test("a newer copy is marked in the text, the chip keeps or undoes, and nothing opens a dialog", async () => {
    const { withEditor } = await import("../test-harness");
    const track = await import("./track-changes");
    const origin = await import("../../../utils/device-label");
    await withEditor(
      {
        content:
          "<p>First passage.</p><p>The quiet harbour slept.</p><p>Last passage.</p>",
      },
      async ({ editor, host }) => {
        track.__resetTrackChanges();
        const handle = track.attachTrackChanges(editor, "piece-1");
        origin.rememberIncomingOrigin("piece-1", {
          device: "iPad",
          at: Date.now(),
        });
        track.markIncomingChange("piece-1");
        editor.commands.setContent(
          "<p>First passage.</p><p>The loud harbour slept.</p><p>Last passage.</p><p>A new ending.</p>",
          { emitUpdate: false },
        );
        handle.consume("piece-1");
        // Worker-less test env: the diff runs at the next idle slot.
        for (let i = 0; i < 20 && !track.getChanges(editor.state).length; i++)
          await new Promise((r) => setTimeout(r, 10));

        const changes = track.getChanges(editor.state);
        expect(changes.map((c) => c.kind)).toEqual(["modified", "added"]);
        expect(changes[0]!.origin?.device).toBe("iPad");
        expect(host.querySelector(".tw-chg-ins")?.textContent).toBe("loud");
        expect(host.querySelector(".tw-chg-del")?.textContent).toBe("quiet");
        expect(host.querySelector(".tw-chg-block--ins")?.textContent).toBe(
          "A new ending.",
        );
        // The struck word is on the page but not in the document.
        expect(editor.getHTML()).not.toContain("quiet");
        expect(editor.getText()).not.toContain("quiet");
        expect(editor.getHTML()).not.toContain("tw-chg");
        const status = host.parentElement!.querySelector(".tw-chg-status");
        expect(status?.textContent).toContain(
          "2 changes since this device last synced",
        );
        // Nothing opened by itself.
        expect(
          document.querySelector("dialog, [aria-modal='true']"),
        ).toBeNull();

        // Hovering the change shows the chip with its origin.
        host
          .querySelector(".tw-chg-ins")!
          .dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 40));
        const chip =
          host.parentElement!.querySelector<HTMLElement>(".tw-chg-chip");
        expect(chip?.hidden).toBe(false);
        expect(chip?.textContent).toContain("From iPad");

        // Undo: an ordinary, undoable edit that would save.
        let updates = 0;
        editor.on("update", () => updates++);
        (
          [...chip!.querySelectorAll("button")].find((b) =>
            b.textContent?.includes("Undo"),
          ) as HTMLButtonElement
        ).click();
        expect(updates).toBe(1);
        expect(editor.getText()).toContain("The quiet harbour slept.");
        expect(track.getChanges(editor.state).map((c) => c.kind)).toEqual([
          "added",
        ]);

        track.keepAllChanges(editor.view);
        expect(
          host.querySelector(".tw-chg, .tw-chg-status, .tw-chg-del"),
        ).toBeNull();
        expect(editor.getText()).toContain("A new ending.");
        handle.destroy();
      },
    );
  });

  test("a previewed past version is read-only and brings back one passage at a time", async () => {
    const { withEditor } = await import("../test-harness");
    const track = await import("./track-changes");
    await withEditor(
      { content: "<p>One.</p><p>Two, revised.</p><p>Three.</p><p>Four.</p>" },
      async ({ editor }) => {
        track.__resetTrackChanges();
        const handle = track.attachTrackChanges(editor, "piece-h");
        const past = editor.schema.nodeFromJSON({
          type: "doc",
          content: ["One.", "Two.", "Three.", "Gone."].map((text) => ({
            type: "paragraph",
            content: [{ type: "text", text }],
          })),
        });
        expect(
          await track.previewVersion(editor.view, past, "Dec 1, 10:00"),
        ).toBe(true);
        expect(track.trackMode(editor.state)).toBe("history");
        expect(editor.view.editable).toBe(false);
        const diffs = track.getChanges(editor.state);
        expect(diffs.map((c) => c.kind)).toEqual(["modified", "modified"]);
        track.restoreChange(editor.view, diffs[0]!.id);
        expect(editor.getText()).toContain("Two.");
        expect(editor.getText()).not.toContain("revised");
        // Only that passage came back; the other difference is still shown.
        expect(editor.getText()).toContain("Four.");
        expect(track.getChanges(editor.state)).toHaveLength(1);
        track.exitVersionPreview(editor.view);
        expect(editor.view.editable).toBe(true);
        expect(track.getChanges(editor.state)).toEqual([]);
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
  const track = await import("./track-changes");
  await withEditor(
    { content: "<p>Alpha.</p><p>Beta.</p>" },
    async ({ editor }) => {
      track.__resetTrackChanges();
      const handle = track.attachTrackChanges(editor, "piece-2");
      // Another code path (the Typst session) swaps the text in first...
      editor.commands.setContent("<p>Alpha.</p><p>Beta, revised.</p>", {
        emitUpdate: false,
      });
      // ...and only then does the route announce the synced copy.
      track.markIncomingChange("piece-2");
      handle.consume("piece-2");
      for (let i = 0; i < 20 && !track.getChanges(editor.state).length; i++)
        await new Promise((r) => setTimeout(r, 10));
      expect(track.getChanges(editor.state).map((c) => c.kind)).toEqual([
        "modified",
      ]);
      handle.destroy();
    },
  );
});

test("a newer copy that lands before the editor mounts is still marked once it does", async () => {
  const { withEditor } = await import("../test-harness");
  const track = await import("./track-changes");
  track.__resetTrackChanges();
  // The page is still booting: no editor yet, only the text it was showing.
  track.markIncomingChange("piece-3", "<p>Alpha.</p><p>Beta.</p>");
  await withEditor(
    { content: "<p>Alpha.</p><p>Beta, revised.</p>" },
    async ({ editor }) => {
      const handle = track.attachTrackChanges(editor, "piece-3");
      handle.consume("piece-3");
      for (let i = 0; i < 20 && !track.getChanges(editor.state).length; i++)
        await new Promise((r) => setTimeout(r, 10));
      expect(track.getChanges(editor.state).map((c) => c.kind)).toEqual([
        "modified",
      ]);
      handle.destroy();
    },
  );
});
