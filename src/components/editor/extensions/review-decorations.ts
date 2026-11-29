/**
 * The decoration plugins the manuscript editor needs at construction for its
 * background readers (quick review, the living desk). The readers themselves,
 * with their judgement clients and storage, live in quick-review.ts and
 * living-desk.ts and start once the editor is open.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { DecorationSet } from "@tiptap/pm/view";

export const quickReviewKey = new PluginKey<DecorationSet>("quickReview");

export const QuickReview = Extension.create({
  name: "quickReview",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: quickReviewKey,
        state: {
          init: () => DecorationSet.empty,
          // These are ephemeral decorations, never marks in the saved manuscript.
          apply: (tr, previous) =>
            tr.getMeta(quickReviewKey) ??
            (tr.docChanged ? DecorationSet.empty : previous),
        },
        props: { decorations: (state) => quickReviewKey.getState(state) },
      }),
    ];
  },
});

export const livingDeskKey = new PluginKey<DecorationSet>(
  "livingDeskDecorations",
);

export const LivingDeskDecorations = Extension.create({
  name: "livingDeskDecorations",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: livingDeskKey,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, previous) =>
            tr.getMeta(livingDeskKey) ?? previous.map(tr.mapping, tr.doc),
        },
        props: { decorations: (state) => livingDeskKey.getState(state) },
      }),
    ];
  },
});
