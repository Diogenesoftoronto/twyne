/**
 * The part of the in-flow tools the editor needs at construction: the
 * passage underline plugin and a handle on the running controller.
 *
 * Kept apart from struggle-tracker.ts, which brings the tool catalogue, the
 * AI client and their schemas; the editor loads that once it is open.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { DecorationSet } from "@tiptap/pm/view";
import type { InFlowController } from "./struggle-tracker";

export const inFlowAnchorKey = new PluginKey<DecorationSet>("inFlowAnchor");

/** Ephemeral underline on the passage a tool is about; never a saved mark. */
export const InFlowAnchor = Extension.create({
  name: "inFlowAnchor",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: inFlowAnchorKey,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, previous) =>
            tr.getMeta(inFlowAnchorKey) ?? previous.map(tr.mapping, tr.doc),
        },
        props: { decorations: (state) => inFlowAnchorKey.getState(state) },
      }),
    ];
  },
});

let controller: InFlowController | null = null;

/** The running in-flow controller, once the tools have started. */
export const inFlowController = () => controller;

export function setInFlowController(next: InFlowController | null): void {
  controller = next;
}
